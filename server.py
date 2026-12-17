"""Zero-dependency HTTP + SQLite backend for Abdulla Raza's Portfolio.

Supports:
- Static file serving for index.html, styles.css, data.js, app.js, and assets/
- Persistent Follower system (Follow / Unfollow + follower count)
- Persistent Custom Projects (Add / Edit / Delete)
- Automatic Follower Notifications whenever a new project is published
- Optional SMTP email dispatch when SMTP_HOST, SMTP_USER, SMTP_PASS env vars are set
"""

from __future__ import annotations

import datetime
import json
import mimetypes
import os
import smtplib
import sqlite3
import threading
import urllib.parse
from email.message import EmailMessage
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("PORTFOLIO_DB_PATH", os.path.join(ROOT_DIR, "portfolio.db"))
PORT = int(os.environ.get("PORT", "8765"))
HOST = os.environ.get("HOST", "0.0.0.0" if "PORT" in os.environ else "127.0.0.1")


def utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS followers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                browser_notify INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                category TEXT NOT NULL,
                metric TEXT NOT NULL,
                theme TEXT NOT NULL,
                summary TEXT NOT NULL,
                outcomes_json TEXT NOT NULL,
                stack_json TEXT NOT NULL,
                github_url TEXT NOT NULL DEFAULT '',
                live_url TEXT NOT NULL DEFAULT '',
                thumbnail TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS notifications (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                project_id TEXT NOT NULL,
                project_title TEXT NOT NULL,
                project_category TEXT NOT NULL,
                message TEXT NOT NULL,
                follower_count_at_send INTEGER NOT NULL DEFAULT 0,
                delivery_status TEXT NOT NULL DEFAULT 'Delivered in-app',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS notification_reads (
                viewer_key TEXT NOT NULL,
                notification_id INTEGER NOT NULL,
                read_at TEXT NOT NULL,
                PRIMARY KEY (viewer_key, notification_id)
            );
            """
        )


def send_smtp_emails_async(followers: list[tuple[str, str]], title: str, category: str, summary: str) -> str:
    host = os.environ.get("SMTP_HOST", "").strip()
    user = os.environ.get("SMTP_USER", "").strip()
    password = os.environ.get("SMTP_PASS", "").strip()
    port = int(os.environ.get("SMTP_PORT", "587"))

    if not (host and user and password) or not followers:
        return f"In-app & browser alert queued for {len(followers)} follower(s)"

    def worker() -> None:
        try:
            with smtplib.SMTP(host, port, timeout=15) as server:
                server.starttls()
                server.login(user, password)
                for name, email_addr in followers:
                    msg = EmailMessage()
                    msg["Subject"] = f"New Data Analytics Project by Abdulla Raza: {title}"
                    msg["From"] = user
                    msg["To"] = email_addr
                    msg.set_content(
                        f"Hi {name},\n\n"
                        f"Abdulla Raza just published a new project on his portfolio:\n"
                        f"Title: {title}\n"
                        f"Category: {category}\n\n"
                        f"{summary}\n\n"
                        f"View it live on the portfolio!\n"
                    )
                    server.send_message(msg)
        except Exception:
            # Keep non-fatal if SMTP rejects in background
            pass

    threading.Thread(target=worker, daemon=True).start()
    return f"In-app + email dispatch triggered for {len(followers)} follower(s)"


def row_to_project(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "title": row["title"],
        "category": row["category"],
        "metric": row["metric"],
        "theme": row["theme"],
        "summary": row["summary"],
        "outcomes": json.loads(row["outcomes_json"]),
        "stack": json.loads(row["stack_json"]),
        "githubUrl": row["github_url"],
        "liveUrl": row["live_url"],
        "thumbnail": row["thumbnail"],
        "createdAt": row["created_at"],
        "isBuiltIn": False,
    }


class PortfolioHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw) if raw else {}

    def guess_type(self, path: str) -> str:
        ctype = super().guess_type(path)
        if ctype == "application/octet-stream":
            guessed, _ = mimetypes.guess_type(path)
            return guessed or ctype
        return ctype

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ("/", "/index.html"):
            index_path = os.path.join(ROOT_DIR, "index.html")
            with open(index_path, "r", encoding="utf-8") as f:
                html = f.read()
            html = html.replace(
                "</head>",
                "  <script>window.__PORTFOLIO_BACKEND__ = true;</script>\n</head>",
                1,
            )
            body = html.encode("utf-8")
            self.send_response(HTTPStatus.OK)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return

        if parsed.path == "/api/state":
            qs = urllib.parse.parse_qs(parsed.query)
            viewer_email = (qs.get("email", [""])[0] or "").strip().lower()
            viewer_key = viewer_email or "guest"

            with get_conn() as conn:
                follower_count = conn.execute("SELECT COUNT(*) FROM followers").fetchone()[0]
                follower_row = None
                if viewer_email:
                    follower_row = conn.execute(
                        "SELECT id, name, email, browser_notify, created_at FROM followers WHERE lower(email) = ?",
                        (viewer_email,),
                    ).fetchone()

                proj_rows = conn.execute(
                    "SELECT * FROM projects ORDER BY created_at ASC"
                ).fetchall()
                notif_rows = conn.execute(
                    """
                    SELECT n.*,
                           CASE WHEN r.notification_id IS NOT NULL THEN 1 ELSE 0 END AS is_read
                    FROM notifications n
                    LEFT JOIN notification_reads r
                      ON r.notification_id = n.id AND r.viewer_key = ?
                    ORDER BY n.id DESC
                    LIMIT 25
                    """,
                    (viewer_key,),
                ).fetchall()
                recent_followers = conn.execute(
                    "SELECT name, email, browser_notify, created_at FROM followers ORDER BY id DESC LIMIT 20"
                ).fetchall()

            notifications = [
                {
                    "id": r["id"],
                    "projectId": r["project_id"],
                    "projectTitle": r["project_title"],
                    "projectCategory": r["project_category"],
                    "message": r["message"],
                    "followerCountAtSend": r["follower_count_at_send"],
                    "deliveryStatus": r["delivery_status"],
                    "createdAt": r["created_at"],
                    "isRead": bool(r["is_read"]),
                }
                for r in notif_rows
            ]

            self._send_json(
                HTTPStatus.OK,
                {
                    "followerCount": follower_count,
                    "isFollowing": follower_row is not None,
                    "follower": (
                        {
                            "name": follower_row["name"],
                            "email": follower_row["email"],
                            "browserNotify": bool(follower_row["browser_notify"]),
                            "createdAt": follower_row["created_at"],
                        }
                        if follower_row
                        else None
                    ),
                    "customProjects": [row_to_project(r) for r in proj_rows],
                    "notifications": notifications,
                    "unreadCount": sum(1 for n in notifications if not n["isRead"]),
                    "followers": [
                        {
                            "name": f["name"],
                            "email": f["email"],
                            "browserNotify": bool(f["browser_notify"]),
                            "createdAt": f["created_at"],
                        }
                        for f in recent_followers
                    ],
                },
            )
            return

        if parsed.path == "/api/projects":
            with get_conn() as conn:
                rows = conn.execute("SELECT * FROM projects ORDER BY created_at ASC").fetchall()
            self._send_json(HTTPStatus.OK, {"projects": [row_to_project(r) for r in rows]})
            return

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        try:
            data = self._read_json()
        except json.JSONDecodeError:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Invalid JSON body"})
            return

        if parsed.path == "/api/follow":
            name = str(data.get("name", "")).strip()
            email = str(data.get("email", "")).strip().lower()
            browser_notify = 1 if data.get("browserNotify", True) else 0
            if not name or "@" not in email:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Valid name and email are required."})
                return

            now = utc_now_iso()
            with get_conn() as conn:
                conn.execute(
                    """
                    INSERT INTO followers (name, email, browser_notify, created_at)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(email) DO UPDATE SET
                      name = excluded.name,
                      browser_notify = excluded.browser_notify
                    """,
                    (name, email, browser_notify, now),
                )
                count = conn.execute("SELECT COUNT(*) FROM followers").fetchone()[0]
            self._send_json(
                HTTPStatus.OK,
                {
                    "isFollowing": True,
                    "followerCount": count,
                    "follower": {"name": name, "email": email, "browserNotify": bool(browser_notify)},
                },
            )
            return

        if parsed.path == "/api/unfollow":
            email = str(data.get("email", "")).strip().lower()
            with get_conn() as conn:
                if email:
                    conn.execute("DELETE FROM followers WHERE lower(email) = ?", (email,))
                count = conn.execute("SELECT COUNT(*) FROM followers").fetchone()[0]
            self._send_json(HTTPStatus.OK, {"isFollowing": False, "followerCount": count})
            return

        if parsed.path == "/api/projects":
            proj_id = str(data.get("id", "")).strip() or f"proj_{int(datetime.datetime.now().timestamp() * 1000)}"
            title = str(data.get("title", "")).strip()
            category = str(data.get("category", "")).strip()
            metric = str(data.get("metric", "")).strip()
            theme = str(data.get("theme", "navy")).strip() or "navy"
            summary = str(data.get("summary", "")).strip()
            outcomes = data.get("outcomes") or []
            stack = data.get("stack") or []
            github_url = str(data.get("githubUrl", "")).strip()
            live_url = str(data.get("liveUrl", "")).strip()
            thumbnail = str(data.get("thumbnail", "")).strip()

            if not title or not category or not summary:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "Title, category, and summary are required."})
                return

            now = utc_now_iso()
            notification_payload = None
            notified_count = 0

            with get_conn() as conn:
                existing = conn.execute("SELECT id FROM projects WHERE id = ?", (proj_id,)).fetchone()
                is_new = existing is None
                conn.execute(
                    """
                    INSERT INTO projects (
                        id, title, category, metric, theme, summary,
                        outcomes_json, stack_json, github_url, live_url, thumbnail, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        title = excluded.title,
                        category = excluded.category,
                        metric = excluded.metric,
                        theme = excluded.theme,
                        summary = excluded.summary,
                        outcomes_json = excluded.outcomes_json,
                        stack_json = excluded.stack_json,
                        github_url = excluded.github_url,
                        live_url = excluded.live_url,
                        thumbnail = excluded.thumbnail
                    """,
                    (
                        proj_id,
                        title,
                        category,
                        metric or "Data Project",
                        theme,
                        summary,
                        json.dumps(outcomes),
                        json.dumps(stack),
                        github_url,
                        live_url,
                        thumbnail,
                        now,
                    ),
                )

                if is_new:
                    followers = conn.execute("SELECT name, email FROM followers").fetchall()
                    notified_count = len(followers)
                    delivery_status = send_smtp_emails_async(
                        [(f["name"], f["email"]) for f in followers],
                        title,
                        category,
                        summary,
                    )
                    msg_text = (
                        f"Abdulla Raza published a new {category} project: {title} ({metric or 'New Case Study'})."
                    )
                    cur = conn.execute(
                        """
                        INSERT INTO notifications (
                            project_id, project_title, project_category,
                            message, follower_count_at_send, delivery_status, created_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?)
                        """,
                        (proj_id, title, category, msg_text, notified_count, delivery_status, now),
                    )
                    notification_payload = {
                        "id": cur.lastrowid,
                        "projectId": proj_id,
                        "projectTitle": title,
                        "projectCategory": category,
                        "message": msg_text,
                        "followerCountAtSend": notified_count,
                        "deliveryStatus": delivery_status,
                        "createdAt": now,
                        "isRead": False,
                    }

                saved_row = conn.execute("SELECT * FROM projects WHERE id = ?", (proj_id,)).fetchone()

            self._send_json(
                HTTPStatus.OK,
                {
                    "project": row_to_project(saved_row),
                    "notification": notification_payload,
                    "notifiedCount": notified_count,
                },
            )
            return

        if parsed.path == "/api/notifications/read":
            viewer_email = str(data.get("email", "")).strip().lower() or "guest"
            notif_id = data.get("notificationId")
            now = utc_now_iso()
            with get_conn() as conn:
                if notif_id is not None:
                    conn.execute(
                        "INSERT OR IGNORE INTO notification_reads (viewer_key, notification_id, read_at) VALUES (?, ?, ?)",
                        (viewer_email, int(notif_id), now),
                    )
                else:
                    ids = conn.execute("SELECT id FROM notifications").fetchall()
                    for r in ids:
                        conn.execute(
                            "INSERT OR IGNORE INTO notification_reads (viewer_key, notification_id, read_at) VALUES (?, ?, ?)",
                            (viewer_email, r["id"], now),
                        )
            self._send_json(HTTPStatus.OK, {"ok": True})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found"})

    def do_DELETE(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/projects/"):
            proj_id = urllib.parse.unquote(parsed.path.split("/api/projects/", 1)[1]).strip()
            with get_conn() as conn:
                conn.execute("DELETE FROM projects WHERE id = ?", (proj_id,))
                conn.execute("DELETE FROM notifications WHERE project_id = ?", (proj_id,))
            self._send_json(HTTPStatus.OK, {"deleted": proj_id})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Endpoint not found"})


def main() -> None:
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), PortfolioHandler)
    print(f"Serving Abdulla Raza Portfolio + Follow/Notify API at http://{HOST}:{PORT}")
    server.serve_forever()


if __name__ == "__main__":
    main()
