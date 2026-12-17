# Abdulla Raza — Data Analyst Portfolio (`dataanalyticshub.cv`)

Interactive Data Analytics portfolio (`SQL · Power BI · Python · Excel`) with a built-in **Project Studio (`+ Add Project`)**, **Follow System**, and **Automatic Project Notifications**.

- **Owner:** Abdulla Raza (`abdullaraza96@gmail.com`)
- **GitHub:** https://github.com/abdullaraza96-tech
- **Custom Domain:** https://dataanalyticshub.cv

## Run Locally (Full Backend + Follow & Notifications)

```bash
python server.py
```

Open `http://127.0.0.1:8765`.

## Go Live on `dataanalyticshub.cv`

### Option A — Full Dynamic Mode (Render / Railway / VPS — recommended for Follow & Notifications)
1. Push this folder to a new GitHub repository under `github.com/abdullaraza96-tech` (e.g. `dataanalyticshub`).
2. Connect that repo on **Render** (`Web Service` using `render.yaml`, Start Command: `python server.py`).
3. In Render Custom Domains, add `dataanalyticshub.cv` and point your domain DNS records as shown by Render.
4. *(Optional)* To send real emails whenever you add a project, add environment variables in Render:
   - `SMTP_HOST` (e.g. `smtp.gmail.com`)
   - `SMTP_PORT` (`587`)
   - `SMTP_USER` (`abdullaraza96@gmail.com`)
   - `SMTP_PASS` (Gmail App Password)

### Option B — Static Mode (GitHub Pages)
1. Push this folder to GitHub and enable **Settings → Pages** (branch `main`, folder `/root`).
2. `CNAME` is already configured with `dataanalyticshub.cv`. Point your DNS `A`/`CNAME` records to GitHub Pages.
   *(Note: Static GitHub Pages has no server database, so Follow/Add-Project falls back to browser `localStorage` per visitor; use Option A for shared multi-user followers and notifications.)*
