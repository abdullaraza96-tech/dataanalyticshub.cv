(function () {
  const D = window.PORTFOLIO_DATA;
  if (!D) return;

  const STORAGE_KEY = "raza_portfolio_custom_projects_v1";
  const IDENTITY_KEY = "raza_follower_identity_v1";
  const LOCAL_FOLLOWERS_KEY = "raza_local_followers_v1";
  const LOCAL_NOTIFS_KEY = "raza_local_notifs_v1";

  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el && text !== undefined) el.textContent = text;
  };

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(title, body) {
    const region = document.getElementById("toastRegion");
    if (!region) return;
    const card = document.createElement("div");
    card.className = "toast-card";
    card.innerHTML = `<strong>${escapeHtml(title)}</strong><p>${escapeHtml(body)}</p>`;
    region.appendChild(card);
    setTimeout(() => {
      card.remove();
    }, 4500);
  }

  function fireBrowserNotification(title, body) {
    if (typeof Notification === "undefined") return;
    if (Notification.permission === "granted") {
      try {
        new Notification(title, { body });
      } catch {
        // Ignore if environment blocks Notification constructor
      }
    }
  }

  function readJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJsonStorage(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
  }

  function getSavedIdentity() {
    return readJsonStorage(IDENTITY_KEY, null);
  }

  function saveIdentity(identity) {
    if (identity) {
      writeJsonStorage(IDENTITY_KEY, identity);
    } else {
      localStorage.removeItem(IDENTITY_KEY);
    }
  }

  // API helper with transparent localStorage fallback for static/GitHub Pages hosting
  let useServerApi = Boolean(window.__PORTFOLIO_BACKEND__);
  let serverState = {
    followerCount: 0,
    isFollowing: false,
    follower: null,
    customProjects: readJsonStorage(STORAGE_KEY, []),
    notifications: readJsonStorage(LOCAL_NOTIFS_KEY, []),
    unreadCount: 0,
    followers: readJsonStorage(LOCAL_FOLLOWERS_KEY, []),
  };

  async function apiFetch(url, options) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `HTTP ${res.status}`);
    }
    return res.json();
  }

  function syncLocalFallbackState() {
    const identity = getSavedIdentity();
    const followers = readJsonStorage(LOCAL_FOLLOWERS_KEY, []);
    const notifs = readJsonStorage(LOCAL_NOTIFS_KEY, []);
    const projs = readJsonStorage(STORAGE_KEY, []);
    const isFollowing = Boolean(
      identity && followers.some((f) => f.email.toLowerCase() === identity.email.toLowerCase())
    );
    serverState = {
      followerCount: followers.length,
      isFollowing,
      follower: isFollowing ? identity : null,
      customProjects: projs,
      notifications: notifs,
      unreadCount: notifs.filter((n) => !n.isRead).length,
      followers,
    };
  }

  async function refreshStateFromBackend(announceNewNotifs = false) {
    const prevTopId = serverState.notifications[0] ? serverState.notifications[0].id : 0;
    const identity = getSavedIdentity();
    const emailQuery = identity && identity.email ? `?email=${encodeURIComponent(identity.email)}` : "";

    if (useServerApi) {
      try {
        const data = await apiFetch(`/api/state${emailQuery}`);
        serverState = data;
        // Keep local mirror synced
        writeJsonStorage(STORAGE_KEY, data.customProjects || []);
      } catch {
        useServerApi = false;
        syncLocalFallbackState();
      }
    } else {
      syncLocalFallbackState();
    }

    renderFollowControls();
    renderNotificationUI();
    renderCarousel();
    renderProjectDoors();

    const newest = serverState.notifications[0];
    if (announceNewNotifs && newest && newest.id > prevTopId && !newest.isRead) {
      showToast("New Project Alert!", newest.message);
      if (serverState.follower && serverState.follower.browserNotify) {
        fireBrowserNotification(`Abdulla Raza: ${newest.projectTitle}`, newest.message);
      }
    }
  }

  // 1. Hydrate Brand & Profile
  setText("brandMark", D.brand.mark);
  setText("heroEyebrow", D.profile.eyebrow);
  setText("heroRoleTitle", D.profile.roleTitle);
  setText("heroRoleSubtitle", D.profile.roleSubtitle);
  setText("archSignature", D.profile.signature);

  const aboutStatement = document.getElementById("aboutStatement");
  if (aboutStatement) {
    aboutStatement.innerHTML = `${escapeHtml(D.profile.aboutHeadlineLead)} <em>${escapeHtml(
      D.profile.aboutHeadlineItalic
    )}</em> ${escapeHtml(D.profile.aboutHeadlineTail)}`;
  }

  // 2. Radial Metrics
  const radialGrid = document.getElementById("radialMetricsGrid");
  if (radialGrid) {
    radialGrid.innerHTML = D.radialMetrics
      .map(
        (m) => `
      <div class="radial-metric ${m.corner}">
        <div class="radial-val">${escapeHtml(m.value)}</div>
        <div class="radial-label">${escapeHtml(m.label)}</div>
      </div>`
      )
      .join("");
  }

  // 3. About Highlights
  const highlightsEl = document.getElementById("aboutHighlights");
  if (highlightsEl) {
    highlightsEl.innerHTML = D.aboutHighlights
      .map(
        (h) => `
      <div class="highlight-item">
        <div class="highlight-val">${escapeHtml(h.value)}</div>
        <div class="highlight-lbl">${escapeHtml(h.label)}</div>
      </div>`
      )
      .join("");
  }

  // 4. Scroll Choreography & Per-Project 3D Doors
  const scrollProgress = document.getElementById("scrollProgress");
  const heroMarquee = document.getElementById("heroMarquee");
  const projectDoorsGrid = document.getElementById("projectDoorsGrid");
  const portalToggleBtn = document.getElementById("portalToggleBtn");
  const floatCards = Array.from(document.querySelectorAll(".hero-float-card"));
  const navLinks = Array.from(document.querySelectorAll(".nav-link"));
  const sections = navLinks
    .map((a) => document.getElementById(a.dataset.section))
    .filter(Boolean);

  const openDoorIds = new Set();

  function updatePortalToggleLabel(projectsList) {
    if (!portalToggleBtn) return;
    const allOpen = projectsList.length > 0 && projectsList.every((p) => openDoorIds.has(p.id));
    portalToggleBtn.textContent = allOpen ? "Close All Doors" : "Open All Doors";
  }

  function renderProjectDoors() {
    if (!projectDoorsGrid) return;
    const custom = serverState.customProjects || [];
    const projects = [...D.workCarousel, ...custom].map((proj, i) => ({
      ...proj,
      num: String(i + 1).padStart(2, "0"),
    }));

    projectDoorsGrid.innerHTML = projects
      .map((proj) => {
        const isOpen = openDoorIds.has(proj.id);
        const thumbHtml = proj.thumbnail
          ? `<div class="door-interior-thumb"><img src="${escapeHtml(proj.thumbnail)}" alt="${escapeHtml(
              proj.title
            )}" /></div>`
          : "";
        return `
      <div class="project-door-card">
        <div class="doorway-scene ${isOpen ? "is-open" : ""}" data-door-id="${escapeHtml(proj.id)}">
          <div class="doorway-frame">
            <div class="doorway-interior">
              <span class="interior-tag">${escapeHtml(proj.num)} · ${escapeHtml(proj.category)}</span>
              ${thumbHtml}
              <div>
                <h3 class="interior-title">${escapeHtml(proj.title)}</h3>
                <div class="interior-metric">${escapeHtml(proj.metric)}</div>
                <p class="interior-summary">${escapeHtml(proj.summary)}</p>
              </div>
              <div class="interior-actions">
                <button type="button" class="interior-btn" data-enter-id="${escapeHtml(proj.id)}">
                  Enter Project →
                </button>
                <button type="button" class="door-close-chip" data-close-id="${escapeHtml(proj.id)}">
                  Close
                </button>
              </div>
            </div>

            <div class="door-wing door-left"><span class="door-handle"></span></div>
            <div class="door-wing door-right"><span class="door-handle"></span></div>

            <div class="door-engraving">
              <span class="door-engraving-num">${escapeHtml(proj.num)}</span>
              <span class="door-engraving-title">${escapeHtml(proj.title)}</span>
              <span class="door-engraving-hint">Click to Open Door</span>
            </div>
          </div>
          <div class="doorway-floor-reflection" aria-hidden="true"></div>
        </div>
      </div>`;
      })
      .join("");

    projectDoorsGrid.querySelectorAll(".doorway-scene").forEach((scene) => {
      scene.addEventListener("click", (e) => {
        const id = scene.dataset.doorId;
        if (e.target.closest("[data-close-id]")) {
          openDoorIds.delete(id);
          scene.classList.remove("is-open");
          updatePortalToggleLabel(projects);
          return;
        }
        if (!scene.classList.contains("is-open")) {
          openDoorIds.add(id);
          scene.classList.add("is-open");
          updatePortalToggleLabel(projects);
          return;
        }
        // Door is already open — entering opens that exact project!
        const projIndex = slides.findIndex((s) => s.id === id);
        if (projIndex >= 0) {
          renderCarousel(projIndex);
          openCaseModal(slides[projIndex]);
        }
      });
    });

    updatePortalToggleLabel(projects);
  }

  if (portalToggleBtn) {
    portalToggleBtn.addEventListener("click", () => {
      const custom = serverState.customProjects || [];
      const projects = [...D.workCarousel, ...custom];
      const allOpen = projects.length > 0 && projects.every((p) => openDoorIds.has(p.id));
      if (allOpen) {
        openDoorIds.clear();
      } else {
        projects.forEach((p) => openDoorIds.add(p.id));
      }
      renderProjectDoors();
    });
  }

  function handleScroll() {
    const scrollTop = window.scrollY;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    if (scrollProgress && docHeight > 0) {
      scrollProgress.style.width = `${Math.min(100, (scrollTop / docHeight) * 100)}%`;
    }

    if (heroMarquee) {
      heroMarquee.style.transform = `translate3d(${-scrollTop * 0.35}px, 0, 0)`;
    }

    let currentId = "";
    const anchorY = scrollTop + window.innerHeight * 0.35;
    for (const sec of sections) {
      if (sec.offsetTop <= anchorY) currentId = sec.id;
    }
    navLinks.forEach((link) => {
      link.classList.toggle("is-active", link.dataset.section === currentId);
    });
  }

  window.addEventListener("scroll", handleScroll, { passive: true });
  handleScroll();

  const heroSection = document.getElementById("hero");
  if (heroSection) {
    heroSection.addEventListener("mousemove", (e) => {
      const nx = e.clientX / window.innerWidth - 0.5;
      const ny = e.clientY / window.innerHeight - 0.5;
      floatCards.forEach((card) => {
        const depth = parseFloat(card.dataset.depth || "0.2");
        const baseRot = card.classList.contains("card-left")
          ? -3
          : card.classList.contains("card-right-crimson")
          ? 3.5
          : -2;
        card.style.transform = `translate3d(${nx * depth * 45}px, ${ny * depth * 35}px, 0) rotate(${baseRot}deg)`;
      });
    });
  }

  // 5. Follow System & Notification Center
  const followBtn = document.getElementById("followBtn");
  const followBtnLabel = document.getElementById("followBtnLabel");
  const followerCountChip = document.getElementById("followerCountChip");
  const heroFollowBtn = document.getElementById("heroFollowBtn");
  const followModal = document.getElementById("followModal");
  const followModalClose = document.getElementById("followModalClose");
  const followForm = document.getElementById("followForm");
  const followStatusBanner = document.getElementById("followStatusBanner");
  const unfollowBtn = document.getElementById("unfollowBtn");

  const notifBellBtn = document.getElementById("notifBellBtn");
  const notifBadge = document.getElementById("notifBadge");
  const notifModal = document.getElementById("notifModal");
  const notifModalClose = document.getElementById("notifModalClose");
  const markAllReadBtn = document.getElementById("markAllReadBtn");
  const notifTabAlerts = document.getElementById("notifTabAlerts");
  const notifTabFollowers = document.getElementById("notifTabFollowers");
  const notifAlertsPane = document.getElementById("notifAlertsPane");
  const notifFollowersPane = document.getElementById("notifFollowersPane");

  function renderFollowControls() {
    const count = serverState.followerCount || 0;
    const isFollowing = Boolean(serverState.isFollowing);
    if (followBtn) followBtn.classList.toggle("is-following", isFollowing);
    if (followBtnLabel) followBtnLabel.textContent = isFollowing ? "Following ✓" : "+ Follow";
    if (followerCountChip) followerCountChip.textContent = String(count);
    if (heroFollowBtn) {
      heroFollowBtn.textContent = isFollowing
        ? `Following Abdulla ✓ (${count})`
        : `+ Follow for Project Alerts (${count})`;
    }
    setText("notifTabFollowerCount", String(count));
  }

  function openFollowModal() {
    if (!followModal) return;
    const identity = serverState.follower || getSavedIdentity();
    if (serverState.isFollowing && identity && followStatusBanner) {
      setText("followActiveName", `Following as ${identity.name}`);
      setText("followActiveEmail", identity.email);
      followStatusBanner.hidden = false;
      document.getElementById("followNameInput").value = identity.name || "";
      document.getElementById("followEmailInput").value = identity.email || "";
      document.getElementById("followBrowserCheck").checked = identity.browserNotify !== false;
      setText("followSubmitBtn", "");
      document.getElementById("followSubmitBtn").innerHTML =
        '<span>Update Alert Preferences</span><span class="pill-arrow" aria-hidden="true">→</span>';
    } else {
      if (followStatusBanner) followStatusBanner.hidden = true;
      document.getElementById("followSubmitBtn").innerHTML =
        '<span>Follow &amp; Enable Alerts</span><span class="pill-arrow" aria-hidden="true">→</span>';
    }
    followModal.hidden = false;
  }

  if (followBtn) followBtn.addEventListener("click", openFollowModal);
  if (heroFollowBtn) heroFollowBtn.addEventListener("click", openFollowModal);
  if (followModalClose && followModal) {
    followModalClose.addEventListener("click", () => (followModal.hidden = true));
    followModal.addEventListener("click", (e) => {
      if (e.target === followModal) followModal.hidden = true;
    });
  }

  if (followForm) {
    followForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = document.getElementById("followNameInput").value.trim();
      const email = document.getElementById("followEmailInput").value.trim().toLowerCase();
      const browserNotify = document.getElementById("followBrowserCheck").checked;
      if (!name || !email) return;

      if (browserNotify && typeof Notification !== "undefined" && Notification.permission === "default") {
        try {
          await Notification.requestPermission();
        } catch {
          // Ignore permission prompt errors
        }
      }

      if (useServerApi) {
        try {
          const resp = await apiFetch("/api/follow", {
            method: "POST",
            body: JSON.stringify({ name, email, browserNotify }),
          });
          saveIdentity(resp.follower);
        } catch (err) {
          showToast("Could not follow", err.message);
          return;
        }
      } else {
        const list = readJsonStorage(LOCAL_FOLLOWERS_KEY, []);
        const idx = list.findIndex((f) => f.email.toLowerCase() === email);
        const rec = { name, email, browserNotify, createdAt: new Date().toISOString() };
        if (idx >= 0) list[idx] = rec;
        else list.unshift(rec);
        writeJsonStorage(LOCAL_FOLLOWERS_KEY, list);
        saveIdentity(rec);
      }

      followModal.hidden = true;
      await refreshStateFromBackend(false);
      showToast("Following Abdulla Raza!", "You will receive instant alerts whenever a new project is published.");
    });
  }

  if (unfollowBtn) {
    unfollowBtn.addEventListener("click", async () => {
      const identity = getSavedIdentity();
      if (!identity) return;
      if (useServerApi) {
        await apiFetch("/api/unfollow", {
          method: "POST",
          body: JSON.stringify({ email: identity.email }),
        });
      } else {
        const filtered = readJsonStorage(LOCAL_FOLLOWERS_KEY, []).filter(
          (f) => f.email.toLowerCase() !== identity.email.toLowerCase()
        );
        writeJsonStorage(LOCAL_FOLLOWERS_KEY, filtered);
      }
      saveIdentity(null);
      followModal.hidden = true;
      await refreshStateFromBackend(false);
      showToast("Unfollowed", "Project notifications have been paused for your account.");
    });
  }

  function renderNotificationUI() {
    const unread = serverState.unreadCount || 0;
    if (notifBadge) {
      notifBadge.textContent = String(unread);
      notifBadge.hidden = unread <= 0;
    }

    if (notifAlertsPane) {
      const list = serverState.notifications || [];
      if (!list.length) {
        notifAlertsPane.innerHTML = `<div class="notif-empty">No project alerts yet. When Abdulla adds a new project via <strong>+ Add Project</strong>, followers will be notified automatically here.</div>`;
      } else {
        notifAlertsPane.innerHTML = list
          .map(
            (n) => `
          <div class="notif-item ${n.isRead ? "" : "is-unread"}">
            <div>
              <div class="notif-item-title">${escapeHtml(n.projectTitle)} · ${escapeHtml(n.projectCategory)}</div>
              <div class="notif-item-msg">${escapeHtml(n.message)}</div>
              <div class="notif-item-meta">${escapeHtml(n.createdAt)} · ${escapeHtml(
              n.deliveryStatus || `Notified ${n.followerCountAtSend || 0} follower(s)`
            )}</div>
            </div>
            <button type="button" class="mini-action-btn notif-jump-btn" data-nid="${n.id}" data-pid="${escapeHtml(
              n.projectId
            )}">View →</button>
          </div>`
          )
          .join("");

        notifAlertsPane.querySelectorAll(".notif-jump-btn").forEach((btn) => {
          btn.addEventListener("click", async () => {
            const nid = Number(btn.dataset.nid);
            const pid = btn.dataset.pid;
            await markNotificationRead(nid);
            notifModal.hidden = true;
            const workSec = document.getElementById("work");
            if (workSec) workSec.scrollIntoView({ behavior: "smooth" });
            const targetIdx = slides.findIndex((s) => s.id === pid);
            if (targetIdx >= 0) {
              renderCarousel(targetIdx);
              openCaseModal(slides[targetIdx]);
            }
          });
        });
      }
    }

    if (notifFollowersPane) {
      const flist = serverState.followers || [];
      if (!flist.length) {
        notifFollowersPane.innerHTML = `<div class="notif-empty">No followers yet. Click <strong>+ Follow</strong> to subscribe to project alerts!</div>`;
      } else {
        notifFollowersPane.innerHTML = flist
          .map(
            (f) => `
          <div class="notif-item">
            <div>
              <div class="notif-item-title">${escapeHtml(f.name)}</div>
              <div class="notif-item-msg">${escapeHtml(f.email)}</div>
              <div class="notif-item-meta">Joined ${escapeHtml(f.createdAt || "")}</div>
            </div>
            <span class="inspector-badge">${f.browserNotify ? "Alerts ON" : "In-App"}</span>
          </div>`
          )
          .join("");
      }
    }
  }

  async function markNotificationRead(notificationId) {
    const identity = getSavedIdentity();
    if (useServerApi) {
      await apiFetch("/api/notifications/read", {
        method: "POST",
        body: JSON.stringify({
          email: identity ? identity.email : "guest",
          notificationId: notificationId ?? null,
        }),
      });
    } else {
      const list = readJsonStorage(LOCAL_NOTIFS_KEY, []).map((n) =>
        notificationId == null || n.id === notificationId ? { ...n, isRead: true } : n
      );
      writeJsonStorage(LOCAL_NOTIFS_KEY, list);
    }
    await refreshStateFromBackend(false);
  }

  if (notifBellBtn && notifModal) {
    notifBellBtn.addEventListener("click", async () => {
      await refreshStateFromBackend(false);
      notifModal.hidden = false;
    });
  }
  if (notifModalClose && notifModal) {
    notifModalClose.addEventListener("click", () => (notifModal.hidden = true));
    notifModal.addEventListener("click", (e) => {
      if (e.target === notifModal) notifModal.hidden = true;
    });
  }
  if (markAllReadBtn) {
    markAllReadBtn.addEventListener("click", () => markNotificationRead(null));
  }
  if (notifTabAlerts && notifTabFollowers) {
    notifTabAlerts.addEventListener("click", () => {
      notifTabAlerts.classList.add("is-active");
      notifTabFollowers.classList.remove("is-active");
      notifAlertsPane.hidden = false;
      notifFollowersPane.hidden = true;
    });
    notifTabFollowers.addEventListener("click", () => {
      notifTabFollowers.classList.add("is-active");
      notifTabAlerts.classList.remove("is-active");
      notifFollowersPane.hidden = false;
      notifAlertsPane.hidden = true;
    });
  }

  // 6. Dynamic Project Storage & 3D Perspective Work Carousel
  function getAllCarouselSlides() {
    const custom = serverState.customProjects || [];
    const combined = [...D.workCarousel, ...custom].map((proj, i) => ({
      ...proj,
      num: String(i + 1).padStart(2, "0"),
    }));
    combined.push({
      id: "__add_slot__",
      num: "+",
      title: "Add Your Next Project",
      category: "PORTFOLIO STUDIO",
      theme: "add-slot",
      metric: "Auto-Notify Followers",
      summary:
        "Built a new SQL, Excel, Power BI, or Python project? Upload a screenshot, add GitHub/dashboard links, and publish it — followers get notified automatically.",
      isAddSlot: true,
    });
    return combined;
  }

  const carouselTrack = document.getElementById("carouselTrack");
  const carouselDots = document.getElementById("carouselDots");
  const workCounter = document.getElementById("workCounter");
  const workPrevBtn = document.getElementById("workPrevBtn");
  const workNextBtn = document.getElementById("workNextBtn");
  const workAutoBtn = document.getElementById("workAutoBtn");
  const carouselStage = document.getElementById("carouselStage");
  const projectQuickJump = document.getElementById("projectQuickJump");

  let slides = getAllCarouselSlides();
  let activeWorkIndex = 0;
  let autoPlayEnabled = true;
  let isHoverPaused = false;
  let autoPlayTimer = null;

  function isAnyModalOpen() {
    return [caseModal, pmModal, contactModal, followModal, notifModal, certModal].some(
      (m) => m && !m.hidden
    );
  }

  function resetAutoPlayTimer() {
    if (autoPlayTimer) clearInterval(autoPlayTimer);
    autoPlayTimer = setInterval(() => {
      if (!autoPlayEnabled || isHoverPaused || isAnyModalOpen() || slides.length < 2) return;
      activeWorkIndex = (activeWorkIndex + 1) % slides.length;
      updateCarouselTransforms();
    }, 3800);
  }

  function updateAutoBtnUI() {
    if (!workAutoBtn) return;
    workAutoBtn.classList.toggle("is-playing", autoPlayEnabled);
    workAutoBtn.setAttribute("aria-pressed", String(autoPlayEnabled));
    workAutoBtn.textContent = autoPlayEnabled ? "Auto: ON" : "Auto: OFF";
  }

  if (workAutoBtn) {
    workAutoBtn.addEventListener("click", () => {
      autoPlayEnabled = !autoPlayEnabled;
      updateAutoBtnUI();
      resetAutoPlayTimer();
    });
  }

  if (carouselStage) {
    carouselStage.addEventListener("mouseenter", () => (isHoverPaused = true));
    carouselStage.addEventListener("mouseleave", () => (isHoverPaused = false));
  }

  function renderQuickJump() {
    if (!projectQuickJump) return;
    const realProjects = slides.filter((s) => !s.isAddSlot);
    projectQuickJump.innerHTML = realProjects
      .map((item, idx) => {
        const isActive = idx === activeWorkIndex;
        return `
      <div class="quick-jump-card ${isActive ? "is-active" : ""}" data-jump-index="${idx}" role="button" tabindex="0">
        <div>
          <span class="quick-jump-meta">${escapeHtml(item.num)} · ${escapeHtml(item.category)}</span>
          <span class="quick-jump-title">${escapeHtml(item.title)}</span>
        </div>
        <button type="button" class="quick-jump-open" data-open-index="${idx}">Open →</button>
      </div>`;
      })
      .join("");

    projectQuickJump.querySelectorAll(".quick-jump-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        const openBtn = e.target.closest("[data-open-index]");
        const idx = Number(openBtn ? openBtn.dataset.openIndex : card.dataset.jumpIndex);
        if (openBtn || idx === activeWorkIndex) {
          activeWorkIndex = idx;
          updateCarouselTransforms();
          openCaseModal(slides[idx]);
          return;
        }
        activeWorkIndex = idx;
        updateCarouselTransforms();
        resetAutoPlayTimer();
      });
    });
  }

  function renderCarousel(focusIndex) {
    slides = getAllCarouselSlides();
    if (typeof focusIndex === "number") {
      activeWorkIndex = Math.max(0, Math.min(slides.length - 1, focusIndex));
    } else if (activeWorkIndex >= slides.length) {
      activeWorkIndex = Math.max(0, slides.length - 1);
    }

    if (!carouselTrack) return;
    carouselTrack.innerHTML = slides
      .map((item, idx) => {
        const thumbMarkup = item.thumbnail
          ? `<div class="slide-thumb-strip"><img src="${escapeHtml(item.thumbnail)}" alt="${escapeHtml(
              item.title
            )} preview" /></div>`
          : "";
        return `
      <article class="work-slide-card theme-${escapeHtml(item.theme || "navy")}" data-index="${idx}" tabindex="0" role="button" aria-label="${escapeHtml(
          item.title
        )}">
        <div class="slide-top">
          <span class="slide-cat">${escapeHtml(item.category)}</span>
          <span class="slide-num">${escapeHtml(item.num)}</span>
        </div>
        <div>
          <h3 class="slide-title">${escapeHtml(item.title)}</h3>
          <p class="slide-summary">${escapeHtml(item.summary)}</p>
          ${thumbMarkup}
        </div>
        <div class="slide-bottom">
          <span class="slide-metric">${escapeHtml(item.metric)}</span>
          <span class="slide-open">${item.isAddSlot ? "+ Open Project Studio" : "Inspect Case →"}</span>
        </div>
      </article>`;
      })
      .join("");

    if (carouselDots) {
      carouselDots.innerHTML = slides
        .map(
          (item, idx) =>
            `<button class="carousel-dot" data-index="${idx}" type="button" aria-label="Slide ${escapeHtml(
              item.num
            )}"></button>`
        )
        .join("");

      carouselDots.querySelectorAll(".carousel-dot").forEach((dot) => {
        dot.addEventListener("click", () => {
          activeWorkIndex = Number(dot.dataset.index);
          updateCarouselTransforms();
        });
      });
    }

    carouselTrack.querySelectorAll(".work-slide-card").forEach((card) => {
      card.addEventListener("click", () => {
        const idx = Number(card.dataset.index);
        if (idx === activeWorkIndex) {
          const item = slides[idx];
          if (item.isAddSlot) {
            openProjectManager(null);
          } else {
            openCaseModal(item);
          }
        } else {
          activeWorkIndex = idx;
          updateCarouselTransforms();
        }
      });
    });

    updateCarouselTransforms();
    renderQuickJump();
    resetAutoPlayTimer();
  }

  function updateCarouselTransforms() {
    if (!carouselTrack) return;
    const totalSlides = slides.length;
    const cards = carouselTrack.querySelectorAll(".work-slide-card");
    const dots = carouselDots ? carouselDots.querySelectorAll(".carousel-dot") : [];
    const spacing = window.innerWidth < 768 ? 220 : 330;

    cards.forEach((card, idx) => {
      let offset = idx - activeWorkIndex;
      if (offset > totalSlides / 2) offset -= totalSlides;
      if (offset < -totalSlides / 2) offset += totalSlides;

      const abs = Math.abs(offset);
      const translateX = offset * spacing;
      const translateZ = -abs * 150;
      const rotateY = offset * -20;
      const scale = Math.max(0.72, 1 - abs * 0.13);
      const opacity = abs > 2 ? 0 : 1 - abs * 0.25;

      card.style.transform = `translate3d(calc(-50% + ${translateX}px), 0, ${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`;
      card.style.zIndex = String(10 - abs);
      card.style.opacity = String(opacity);
      card.style.pointerEvents = abs > 2 ? "none" : "auto";
    });

    dots.forEach((d, idx) => d.classList.toggle("is-active", idx === activeWorkIndex));
    if (projectQuickJump) {
      projectQuickJump.querySelectorAll(".quick-jump-card").forEach((c) => {
        c.classList.toggle("is-active", Number(c.dataset.jumpIndex) === activeWorkIndex);
      });
    }
    if (workCounter) {
      workCounter.textContent = `${String(activeWorkIndex + 1).padStart(2, "0")} / ${String(
        totalSlides
      ).padStart(2, "0")}`;
    }
  }

  if (workPrevBtn) {
    workPrevBtn.addEventListener("click", () => {
      activeWorkIndex = (activeWorkIndex - 1 + slides.length) % slides.length;
      updateCarouselTransforms();
    });
  }

  if (workNextBtn) {
    workNextBtn.addEventListener("click", () => {
      activeWorkIndex = (activeWorkIndex + 1) % slides.length;
      updateCarouselTransforms();
    });
  }

  window.addEventListener("resize", updateCarouselTransforms);

  // Case Study Modal + Edit/Delete Custom Projects
  const caseModal = document.getElementById("caseModal");
  const caseModalClose = document.getElementById("caseModalClose");
  const caseModalThumbWrap = document.getElementById("caseModalThumbWrap");
  const caseModalThumb = document.getElementById("caseModalThumb");
  const caseModalLinks = document.getElementById("caseModalLinks");
  const caseModalManage = document.getElementById("caseModalManage");
  const editCustomProjectBtn = document.getElementById("editCustomProjectBtn");
  const deleteCustomProjectBtn = document.getElementById("deleteCustomProjectBtn");
  let activeModalProject = null;

  function openCaseModal(item) {
    if (!caseModal) return;
    activeModalProject = item;
    setText("caseModalCategory", `${item.num} · ${item.category}`);
    setText("caseModalTitle", item.title);
    setText("caseModalMetric", item.metric);
    setText("caseModalSummary", item.summary);

    if (caseModalThumbWrap && caseModalThumb) {
      if (item.thumbnail) {
        caseModalThumb.src = item.thumbnail;
        caseModalThumbWrap.hidden = false;
      } else {
        caseModalThumb.removeAttribute("src");
        caseModalThumbWrap.hidden = true;
      }
    }

    const outcomesEl = document.getElementById("caseModalOutcomes");
    if (outcomesEl) {
      const list = Array.isArray(item.outcomes) && item.outcomes.length ? item.outcomes : [item.summary];
      outcomesEl.innerHTML = list.map((o) => `<li>${escapeHtml(o)}</li>`).join("");
    }

    const stackEl = document.getElementById("caseModalStack");
    if (stackEl) {
      stackEl.innerHTML = (item.stack || [])
        .map((s) => `<span class="stack-chip">${escapeHtml(s)}</span>`)
        .join("");
    }

    if (caseModalLinks) {
      const links = [];
      if (item.githubUrl) {
        links.push(
          `<a class="ext-link-pill" href="${escapeHtml(item.githubUrl)}" target="_blank" rel="noopener noreferrer">GitHub Repo ↗</a>`
        );
      }
      if (item.liveUrl) {
        links.push(
          `<a class="ext-link-pill" href="${escapeHtml(item.liveUrl)}" target="_blank" rel="noopener noreferrer">Live Dashboard / Report ↗</a>`
        );
      }
      caseModalLinks.innerHTML = links.join("");
    }

    if (caseModalManage) {
      caseModalManage.hidden = Boolean(item.isBuiltIn);
    }

    caseModal.hidden = false;
  }

  if (editCustomProjectBtn) {
    editCustomProjectBtn.addEventListener("click", () => {
      if (!activeModalProject || activeModalProject.isBuiltIn) return;
      const toEdit = activeModalProject;
      caseModal.hidden = true;
      openProjectManager(toEdit);
    });
  }

  if (deleteCustomProjectBtn) {
    deleteCustomProjectBtn.addEventListener("click", async () => {
      if (!activeModalProject || activeModalProject.isBuiltIn) return;
      const id = activeModalProject.id;
      if (useServerApi) {
        await apiFetch(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
      } else {
        const remaining = readJsonStorage(STORAGE_KEY, []).filter((p) => p.id !== id);
        writeJsonStorage(STORAGE_KEY, remaining);
      }
      caseModal.hidden = true;
      await refreshStateFromBackend(false);
      renderCarousel(0);
      showToast("Project Removed", "Removed from your portfolio showcase.");
    });
  }

  if (caseModalClose && caseModal) {
    caseModalClose.addEventListener("click", () => (caseModal.hidden = true));
    caseModal.addEventListener("click", (e) => {
      if (e.target === caseModal) caseModal.hidden = true;
    });
  }

  // Project Manager Studio Modal (Add / Edit / Notify Followers)
  const pmModal = document.getElementById("projectManagerModal");
  const pmModalClose = document.getElementById("pmModalClose");
  const projectForm = document.getElementById("projectForm");
  const pmThumbFile = document.getElementById("pmThumbFile");
  const pmThumbPreview = document.getElementById("pmThumbPreview");
  const pmThumbPreviewImg = document.getElementById("pmThumbPreviewImg");
  const pmClearThumbBtn = document.getElementById("pmClearThumbBtn");
  const exportProjectsBtn = document.getElementById("exportProjectsBtn");
  const openAddProjectBtn = document.getElementById("openAddProjectBtn");
  const headerAddProjectBtn = document.getElementById("headerAddProjectBtn");

  let pendingThumbDataUrl = "";

  function openProjectManager(editItem) {
    if (!pmModal || !projectForm) return;
    projectForm.reset();
    pendingThumbDataUrl = "";

    if (editItem) {
      setText("pmModalTitle", "Edit Analytics Project");
      document.getElementById("pmProjectId").value = editItem.id;
      document.getElementById("pmTitle").value = editItem.title || "";
      document.getElementById("pmCategory").value = editItem.category || "";
      document.getElementById("pmMetric").value = editItem.metric || "";
      document.getElementById("pmTheme").value = editItem.theme || "navy";
      document.getElementById("pmSummary").value = editItem.summary || "";
      document.getElementById("pmOutcomes").value = (editItem.outcomes || []).join("\n");
      document.getElementById("pmStack").value = (editItem.stack || []).join(", ");
      document.getElementById("pmGithubUrl").value = editItem.githubUrl || "";
      document.getElementById("pmLiveUrl").value = editItem.liveUrl || "";
      pendingThumbDataUrl = editItem.thumbnail || "";
    } else {
      setText("pmModalTitle", "Add a New Analytics Project");
      document.getElementById("pmProjectId").value = "";
    }

    if (pmThumbPreview && pmThumbPreviewImg) {
      if (pendingThumbDataUrl) {
        pmThumbPreviewImg.src = pendingThumbDataUrl;
        pmThumbPreview.hidden = false;
      } else {
        pmThumbPreview.hidden = true;
      }
    }

    pmModal.hidden = false;
  }

  if (openAddProjectBtn) openAddProjectBtn.addEventListener("click", () => openProjectManager(null));
  if (headerAddProjectBtn) headerAddProjectBtn.addEventListener("click", () => openProjectManager(null));

  if (pmModalClose && pmModal) {
    pmModalClose.addEventListener("click", () => (pmModal.hidden = true));
    pmModal.addEventListener("click", (e) => {
      if (e.target === pmModal) pmModal.hidden = true;
    });
  }

  if (pmThumbFile) {
    pmThumbFile.addEventListener("change", () => {
      const file = pmThumbFile.files && pmThumbFile.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxW = 960;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          pendingThumbDataUrl = canvas.toDataURL("image/jpeg", 0.84);
          if (pmThumbPreviewImg && pmThumbPreview) {
            pmThumbPreviewImg.src = pendingThumbDataUrl;
            pmThumbPreview.hidden = false;
          }
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });
  }

  if (pmClearThumbBtn) {
    pmClearThumbBtn.addEventListener("click", () => {
      pendingThumbDataUrl = "";
      if (pmThumbFile) pmThumbFile.value = "";
      if (pmThumbPreview) pmThumbPreview.hidden = true;
    });
  }

  if (projectForm) {
    projectForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const existingId = document.getElementById("pmProjectId").value.trim();
      const title = document.getElementById("pmTitle").value.trim();
      const category = document.getElementById("pmCategory").value.trim().toUpperCase();
      const metric = document.getElementById("pmMetric").value.trim();
      const theme = document.getElementById("pmTheme").value;
      const summary = document.getElementById("pmSummary").value.trim();
      const outcomesRaw = document.getElementById("pmOutcomes").value;
      const stackRaw = document.getElementById("pmStack").value;
      const githubUrl = document.getElementById("pmGithubUrl").value.trim();
      const liveUrl = document.getElementById("pmLiveUrl").value.trim();

      const outcomes = outcomesRaw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const stack = stackRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        id: existingId || `proj_${Date.now()}`,
        title,
        category,
        metric,
        theme,
        summary,
        outcomes: outcomes.length ? outcomes : [summary],
        stack: stack.length ? stack : ["Data Analytics"],
        githubUrl,
        liveUrl,
        thumbnail: pendingThumbDataUrl,
        isBuiltIn: false,
      };

      let notifiedCount = 0;
      let isNew = !existingId;

      if (useServerApi) {
        try {
          const resp = await apiFetch("/api/projects", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          notifiedCount = resp.notifiedCount || 0;
        } catch (err) {
          showToast("Save Error", err.message);
          return;
        }
      } else {
        const list = readJsonStorage(STORAGE_KEY, []);
        const idx = list.findIndex((p) => p.id === payload.id);
        if (idx >= 0) {
          list[idx] = payload;
          isNew = false;
        } else {
          list.push(payload);
        }
        writeJsonStorage(STORAGE_KEY, list);
        if (isNew) {
          const followers = readJsonStorage(LOCAL_FOLLOWERS_KEY, []);
          notifiedCount = followers.length;
          const notifs = readJsonStorage(LOCAL_NOTIFS_KEY, []);
          notifs.unshift({
            id: Date.now(),
            projectId: payload.id,
            projectTitle: title,
            projectCategory: category,
            message: `Abdulla Raza published a new ${category} project: ${title} (${metric}).`,
            followerCountAtSend: notifiedCount,
            deliveryStatus: `In-app alert queued for ${notifiedCount} follower(s)`,
            createdAt: new Date().toISOString(),
            isRead: false,
          });
          writeJsonStorage(LOCAL_NOTIFS_KEY, notifs);
        }
      }

      pmModal.hidden = true;
      await refreshStateFromBackend(false);
      const targetIdx = slides.findIndex((s) => s.id === payload.id);
      renderCarousel(targetIdx >= 0 ? targetIdx : D.workCarousel.length);

      if (isNew) {
        const msg = `Published "${title}" & notified ${notifiedCount} follower(s)!`;
        showToast("Project Published & Notified!", msg);
        fireBrowserNotification(`New Project: ${title}`, msg);
      } else {
        showToast("Project Updated", `Saved changes to "${title}".`);
      }
    });
  }

  if (exportProjectsBtn) {
    exportProjectsBtn.addEventListener("click", () => {
      const custom = serverState.customProjects || [];
      const blob = new Blob([JSON.stringify(custom, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "abdulla-raza-custom-projects.json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });
  }

  // 7. Core Analytics Labs (Rapido Power BI, SQL Window Workbench, Pandas EDA)
  const labTabs = document.getElementById("labTabs");
  const labWindowBody = document.getElementById("labWindowBody");
  let activeLabId = D.analyticsLabs[0].id;
  let activeRapidoView = Object.keys(D.rapidoViews)[0];
  let activeSqlPattern = Object.keys(D.sqlPatterns)[0];
  let activeEdaStage = Object.keys(D.edaStages)[0];

  function renderLabs() {
    if (!labTabs) return;
    labTabs.innerHTML = D.analyticsLabs
      .map(
        (lab, i) => `
      <button class="lab-tab ${lab.id === activeLabId ? "is-active" : ""}" data-lab="${lab.id}" type="button">
        0${i + 1} · ${escapeHtml(lab.title)}
      </button>`
      )
      .join("");

    labTabs.querySelectorAll(".lab-tab").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeLabId = btn.dataset.lab;
        renderLabs();
      });
    });

    const activeLab = D.analyticsLabs.find((l) => l.id === activeLabId) || D.analyticsLabs[0];
    setText("labBadge", activeLab.badge);
    setText("labTitle", activeLab.title);
    setText("labTagline", activeLab.tagline);
    setText("labDesc", activeLab.description);
    setText("labWindowTitle", `${activeLab.id}.${D.brand.domain || "dataanalyticshub.cv"}`);

    const labStackEl = document.getElementById("labStack");
    if (labStackEl) {
      labStackEl.innerHTML = activeLab.stack
        .map((s) => `<span class="stack-chip">${escapeHtml(s)}</span>`)
        .join("");
    }

    renderLabWindow(activeLab.id);
  }

  function renderLabWindow(id) {
    if (!labWindowBody) return;

    if (id === "rapido") {
      const views = Object.keys(D.rapidoViews);
      const view = D.rapidoViews[activeRapidoView];
      labWindowBody.innerHTML = `
        <div class="seg-pills">
          ${views
            .map(
              (v) =>
                `<button type="button" class="seg-btn ${v === activeRapidoView ? "is-active" : ""}" data-view="${escapeHtml(
                  v
                )}">${escapeHtml(v)}</button>`
            )
            .join("")}
        </div>
        <div class="rapido-kpis">
          ${view.kpis
            .map(
              (k) => `
            <div class="rapido-kpi ${k.alert ? "is-alert" : ""}">
              <small>${escapeHtml(k.label)}</small>
              <strong>${escapeHtml(k.value)}</strong>
              <span>${escapeHtml(k.sub)}</span>
            </div>`
            )
            .join("")}
        </div>
        <div>
          <div style="font-family:var(--font-mono);font-size:0.66rem;color:#64748b;margin-bottom:10px;text-transform:uppercase;">
            ${escapeHtml(view.barsTitle)}
          </div>
          ${view.bars
            .map(
              (b) => `
            <div class="driver-row">
              <div class="driver-head"><span>${escapeHtml(b.name)}</span><span>${escapeHtml(b.value)}</span></div>
              <div class="driver-bar"><div class="driver-fill" style="width:${b.pct}%"></div></div>
            </div>`
            )
            .join("")}
        </div>
      `;

      labWindowBody.querySelectorAll(".seg-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeRapidoView = btn.dataset.view;
          renderLabWindow("rapido");
        });
      });
      return;
    }

    if (id === "sql") {
      const patterns = Object.keys(D.sqlPatterns);
      const pat = D.sqlPatterns[activeSqlPattern];
      labWindowBody.innerHTML = `
        <div class="seg-pills">
          ${patterns
            .map(
              (p) =>
                `<button type="button" class="seg-btn ${p === activeSqlPattern ? "is-active" : ""}" data-pat="${escapeHtml(
                  p
                )}">${escapeHtml(p)}</button>`
            )
            .join("")}
        </div>
        <pre class="sql-code-box">${escapeHtml(pat.query)}</pre>
        <table class="sql-result-table">
          <thead>
            <tr>${pat.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("")}</tr>
          </thead>
          <tbody>
            ${pat.rows
              .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
              .join("")}
          </tbody>
        </table>
      `;

      labWindowBody.querySelectorAll(".seg-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          activeSqlPattern = btn.dataset.pat;
          renderLabWindow("sql");
        });
      });
      return;
    }

    const stages = Object.keys(D.edaStages);
    const rows = D.edaStages[activeEdaStage];
    labWindowBody.innerHTML = `
      <div class="seg-pills">
        ${stages
          .map(
            (st) =>
              `<button type="button" class="seg-btn ${st === activeEdaStage ? "is-active" : ""}" data-stage="${escapeHtml(
                st
              )}">${escapeHtml(st)}</button>`
          )
          .join("")}
      </div>
      <div>
        ${rows
          .map(
            (r) => `
          <div class="eda-row">
            <div>
              <div class="eda-step">${escapeHtml(r.step)}</div>
              <div class="eda-res">${escapeHtml(r.result)}</div>
            </div>
            <span class="eda-status">${escapeHtml(r.status)}</span>
          </div>`
          )
          .join("")}
      </div>
    `;

    labWindowBody.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeEdaStage = btn.dataset.stage;
        renderLabWindow("eda");
      });
    });
  }

  renderLabs();

  // 8. Interactive 2D Physics Skills Bubbles
  const arena = document.getElementById("physicsArena");
  const filterButtons = Array.from(document.querySelectorAll(".filter-pill"));
  let activeCategory = "All";
  let selectedSkillName = D.skillsStack[0].name;

  function updateInspector(skill) {
    setText("inspectorLevel", skill.level);
    setText("inspectorName", skill.name);
    setText("inspectorDetail", skill.detail);
  }

  if (arena) {
    const bubbles = [];
    const pointer = { x: -9999, y: -9999, active: false };
    let draggedBubble = null;
    let dragOffsetX = 0;
    let dragOffsetY = 0;
    let lastDragX = 0;
    let lastDragY = 0;

    function initBubbles() {
      const w = arena.clientWidth || 960;
      const h = arena.clientHeight || 390;

      D.skillsStack.forEach((skill, idx) => {
        const radius = skill.name.length > 12 ? 50 : skill.name.length > 6 ? 44 : 39;
        const el = document.createElement("button");
        el.type = "button";
        el.className = `skill-bubble tone-${skill.tone}`;
        el.textContent = skill.name;
        el.style.width = `${radius * 2}px`;
        el.style.height = `${radius * 2}px`;
        if (skill.name === selectedSkillName) el.classList.add("is-selected");

        const cols = 6;
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const startX = (w / (cols + 1)) * (col + 1) + (Math.random() - 0.5) * 24;
        const startY = 76 + row * 105 + (Math.random() - 0.5) * 18;

        const node = {
          skill,
          el,
          r: radius,
          x: Math.max(radius + 8, Math.min(w - radius - 8, startX)),
          y: Math.max(radius + 8, Math.min(h - radius - 8, startY)),
          vx: (Math.random() - 0.5) * 1.1,
          vy: (Math.random() - 0.5) * 1.1,
        };

        el.addEventListener("pointerdown", (e) => {
          draggedBubble = node;
          const rect = arena.getBoundingClientRect();
          dragOffsetX = e.clientX - rect.left - node.x;
          dragOffsetY = e.clientY - rect.top - node.y;
          lastDragX = node.x;
          lastDragY = node.y;
          el.setPointerCapture(e.pointerId);

          selectedSkillName = skill.name;
          bubbles.forEach((b) =>
            b.el.classList.toggle("is-selected", b.skill.name === selectedSkillName)
          );
          updateInspector(skill);
        });

        el.addEventListener("pointermove", (e) => {
          if (draggedBubble !== node) return;
          const rect = arena.getBoundingClientRect();
          const nx = e.clientX - rect.left - dragOffsetX;
          const ny = e.clientY - rect.top - dragOffsetY;
          node.vx = (nx - lastDragX) * 0.45;
          node.vy = (ny - lastDragY) * 0.45;
          lastDragX = nx;
          lastDragY = ny;
          node.x = nx;
          node.y = ny;
        });

        const endDrag = () => {
          if (draggedBubble === node) draggedBubble = null;
        };
        el.addEventListener("pointerup", endDrag);
        el.addEventListener("pointercancel", endDrag);

        arena.appendChild(el);
        bubbles.push(node);
      });
    }

    arena.addEventListener("pointermove", (e) => {
      const rect = arena.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.active = true;
    });

    arena.addEventListener("pointerleave", () => {
      pointer.active = false;
    });

    filterButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        activeCategory = btn.dataset.cat;
        filterButtons.forEach((b) => b.classList.toggle("is-active", b === btn));
        bubbles.forEach((b) => {
          const match = activeCategory === "All" || b.skill.category === activeCategory;
          b.el.classList.toggle("is-dimmed", !match);
        });
      });
    });

    function stepPhysics() {
      const w = arena.clientWidth || 960;
      const h = arena.clientHeight || 390;

      for (let i = 0; i < bubbles.length; i++) {
        const a = bubbles[i];
        if (a !== draggedBubble) {
          a.vx *= 0.985;
          a.vy *= 0.985;
          a.vy += 0.012;

          if (pointer.active) {
            const dx = a.x - pointer.x;
            const dy = a.y - pointer.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 1 && dist < 115) {
              const push = ((115 - dist) / 115) * 0.55;
              a.vx += (dx / dist) * push;
              a.vy += (dy / dist) * push;
            }
          }

          a.x += a.vx;
          a.y += a.vy;
        }

        if (a.x - a.r < 6) {
          a.x = a.r + 6;
          a.vx = Math.abs(a.vx) * 0.8;
        } else if (a.x + a.r > w - 6) {
          a.x = w - a.r - 6;
          a.vx = -Math.abs(a.vx) * 0.8;
        }

        if (a.y - a.r < 6) {
          a.y = a.r + 6;
          a.vy = Math.abs(a.vy) * 0.8;
        } else if (a.y + a.r > h - 6) {
          a.y = h - a.r - 6;
          a.vy = -Math.abs(a.vy) * 0.72;
        }
      }

      for (let i = 0; i < bubbles.length; i++) {
        for (let j = i + 1; j < bubbles.length; j++) {
          const a = bubbles[i];
          const b = bubbles[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy) || 0.01;
          const minDist = a.r + b.r + 6;

          if (dist < minDist) {
            const overlap = (minDist - dist) * 0.5;
            const nx = dx / dist;
            const ny = dy / dist;

            if (a !== draggedBubble) {
              a.x -= nx * overlap;
              a.y -= ny * overlap;
              a.vx -= nx * 0.08;
              a.vy -= ny * 0.08;
            }
            if (b !== draggedBubble) {
              b.x += nx * overlap;
              b.y += ny * overlap;
              b.vx += nx * 0.08;
              b.vy += ny * 0.08;
            }
          }
        }
      }

      bubbles.forEach((b) => {
        b.el.style.transform = `translate3d(${b.x - b.r}px, ${b.y - b.r}px, 0)`;
      });

      requestAnimationFrame(stepPhysics);
    }

    initBubbles();
    updateInspector(D.skillsStack[0]);
    requestAnimationFrame(stepPhysics);
  }

  // 9. Education & Recognition
  setText("eduEyebrow", D.education.eyebrow);
  setText("eduDegree", D.education.degree);
  setText("eduSubtitle", D.education.subtitle);
  setText("eduPeriod", D.education.period);
  setText("recognitionCount", D.recognition.count);
  setText("recognitionSubtitle", D.recognition.subtitle);

  const certModal = document.getElementById("certModal");
  const certModalClose = document.getElementById("certModalClose");
  const certViewerStage = document.getElementById("certViewerStage");
  const certFactsGrid = document.getElementById("certFactsGrid");
  const certModalActions = document.getElementById("certModalActions");

  function openCertModal(item) {
    if (!certModal || !item) return;
    setText("certModalEyebrow", item.verifiedLabel ? `✓ ${item.verifiedLabel.toUpperCase()}` : "VERIFIED CREDENTIAL");
    setText("certModalTitle", item.title);

    if (certViewerStage) {
      if (item.previewImage) {
        certViewerStage.innerHTML = `<img src="${escapeHtml(item.previewImage)}" alt="${escapeHtml(
          item.title
        )}" />`;
      } else if (item.verifyUrl) {
        certViewerStage.innerHTML = `
          <div class="cert-hr-facsimile cert-hr-facsimile-lg">
            <div class="hr-top-bar">
              <span>HACKERRANK SKILL CERTIFICATION</span>
              <span class="hr-badge-seal">✓ VERIFIED CREDENTIAL</span>
            </div>
            <div style="text-align:center;padding:18px 8px;">
              <div style="font-size:0.72rem;letter-spacing:0.18em;color:#475569;margin-bottom:8px;">CERTIFICATE OF ACCOMPLISHMENT</div>
              <div class="hr-cert-title" style="font-size:2.35rem;">SQL (Intermediate)</div>
              <div style="font-size:0.74rem;color:#64748b;margin:10px 0 4px;">PRESENTED TO</div>
              <div class="hr-cert-name" style="font-size:1.95rem;">Abdulla Raza</div>
              <p style="font-size:0.78rem;color:#475569;margin:10px 0 0;">
                The bearer of this certificate has passed the HackerRank skill certification test (complex joins, unions, and sub-queries).
              </p>
            </div>
            <div class="hr-cert-foot">
              <span>Earned on: <strong>03 Aug, 2026</strong> · ID: <strong>9553B5A8AB68</strong></span>
              <span>Signed: <strong>Harishankaran K</strong> (CTO, HackerRank)</span>
            </div>
          </div>`;
      } else {
        certViewerStage.innerHTML = "";
      }
    }

    if (certFactsGrid) {
      const facts = item.metaFacts || [];
      certFactsGrid.innerHTML = facts
        .map((f) => `<div class="cert-fact-pill">${escapeHtml(f)}</div>`)
        .join("");
    }

    if (certModalActions) {
      const links = [];
      if (item.verifyUrl) {
        links.push(
          `<a class="ext-link-pill" href="${escapeHtml(
            item.verifyUrl
          )}" target="_blank" rel="noopener noreferrer">Verify Live on HackerRank ↗</a>`
        );
      }
      if (item.iframeUrl) {
        links.push(
          `<a class="ext-link-pill" href="${escapeHtml(
            item.iframeUrl
          )}" target="_blank" rel="noopener noreferrer">Open Official Embed ↗</a>`
        );
      }
      if (item.pdfUrl) {
        links.push(
          `<a class="ext-link-pill" href="${escapeHtml(
            item.pdfUrl
          )}" target="_blank" rel="noopener noreferrer">Open Original PDF ↗</a>`
        );
      }
      certModalActions.innerHTML = links.join("");
    }

    certModal.hidden = false;
  }

  if (certModalClose && certModal) {
    certModalClose.addEventListener("click", () => (certModal.hidden = true));
    certModal.addEventListener("click", (e) => {
      if (e.target === certModal) certModal.hidden = true;
    });
  }

  const recList = document.getElementById("recognitionList");
  if (recList) {
    recList.innerHTML = D.recognition.items
      .map((item, idx) => {
        const hasCert = Boolean(item.previewImage || item.iframeUrl || item.verifyUrl);
        return `
      <li class="recognition-item">
        <div>
          <div class="rec-title">${escapeHtml(item.title)}</div>
          <div class="rec-focus">${escapeHtml(item.focus)}</div>
        </div>
        <div class="rec-right">
          <div class="rec-meta">${escapeHtml(item.issuer)} · ${escapeHtml(item.year)}</div>
          ${
            hasCert
              ? `<div class="rec-actions">
                  <span class="rec-verified-pill">✓ ${escapeHtml(item.verifiedLabel || "Verified")}</span>
                  <button type="button" class="rec-view-btn" data-cert-idx="${idx}">View Certificate</button>
                  ${
                    item.verifyUrl
                      ? `<a class="rec-view-btn" href="${escapeHtml(
                          item.verifyUrl
                        )}" target="_blank" rel="noopener noreferrer">Verify Live ↗</a>`
                      : ""
                  }
                </div>`
              : ""
          }
        </div>
      </li>`;
      })
      .join("");

    recList.querySelectorAll("[data-cert-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = D.recognition.items[Number(btn.dataset.certIdx)];
        openCertModal(item);
      });
    });
  }

  const verifiedCertGrid = document.getElementById("verifiedCertGrid");
  if (verifiedCertGrid) {
    const certItems = D.recognition.items.filter((it) => it.previewImage || it.iframeUrl);
    verifiedCertGrid.innerHTML = certItems
      .map((item) => {
        const origIdx = D.recognition.items.indexOf(item);
        const previewHtml = item.previewImage
          ? `<img src="${escapeHtml(item.previewImage)}" alt="${escapeHtml(item.title)}" />`
          : `<div class="cert-hr-facsimile">
              <div class="hr-top-bar">
                <span>HACKERRANK SKILL CERTIFICATE</span>
                <span class="hr-badge-seal">✓ VERIFIED</span>
              </div>
              <div>
                <div style="font-size:0.66rem;letter-spacing:0.14em;color:#475569;">CERTIFICATE OF ACCOMPLISHMENT</div>
                <div class="hr-cert-title">SQL (Intermediate)</div>
                <div class="hr-cert-name">Abdulla Raza</div>
              </div>
              <div class="hr-cert-foot">
                <span>Earned: 03 Aug, 2026</span>
                <span>ID: 9553B5A8AB68</span>
              </div>
            </div>`;
        return `
      <article class="cert-showcase-card">
        <div class="cert-preview-box" data-cert-open="${origIdx}" role="button" tabindex="0" aria-label="Inspect ${escapeHtml(
          item.title
        )}">
          ${previewHtml}
        </div>
        <div class="cert-card-body">
          <h3 class="cert-card-title">${escapeHtml(item.title)}</h3>
          <div class="cert-card-meta">${escapeHtml(item.issuer)} · ${escapeHtml(item.year)}</div>
          <div class="rec-actions">
            <button type="button" class="rec-view-btn" data-cert-open="${origIdx}">Inspect Certificate</button>
            ${
              item.verifyUrl
                ? `<a class="rec-view-btn" href="${escapeHtml(
                    item.verifyUrl
                  )}" target="_blank" rel="noopener noreferrer">Verify on HackerRank ↗</a>`
                : ""
            }
            ${
              item.pdfUrl
                ? `<a class="rec-view-btn" href="${escapeHtml(
                    item.pdfUrl
                  )}" target="_blank" rel="noopener noreferrer">Open PDF ↗</a>`
                : ""
            }
          </div>
        </div>
      </article>`;
      })
      .join("");

    verifiedCertGrid.querySelectorAll("[data-cert-open]").forEach((el) => {
      el.addEventListener("click", () => {
        const item = D.recognition.items[Number(el.dataset.certOpen)];
        openCertModal(item);
      });
    });
  }

  // 10. Contact Modal & Copy Email
  const contactModal = document.getElementById("contactModal");
  const openContactBtn = document.getElementById("openContactBtn");
  const footerContactBtn = document.getElementById("footerContactBtn");
  const contactModalClose = document.getElementById("contactModalClose");
  const contactForm = document.getElementById("contactForm");
  const formSuccess = document.getElementById("formSuccess");
  const copyEmailBtn = document.getElementById("copyEmailBtn");

  const openContact = () => {
    if (contactModal) contactModal.hidden = false;
  };
  if (openContactBtn) openContactBtn.addEventListener("click", openContact);
  if (footerContactBtn) footerContactBtn.addEventListener("click", openContact);

  if (contactModalClose && contactModal) {
    contactModalClose.addEventListener("click", () => (contactModal.hidden = true));
    contactModal.addEventListener("click", (e) => {
      if (e.target === contactModal) contactModal.hidden = true;
    });
  }

  if (contactForm && formSuccess) {
    contactForm.addEventListener("submit", (e) => {
      e.preventDefault();
      contactForm.hidden = true;
      formSuccess.hidden = false;
    });
  }

  if (copyEmailBtn) {
    copyEmailBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(D.brand.email);
        copyEmailBtn.textContent = `${D.brand.email} · Copied!`;
        setTimeout(() => {
          copyEmailBtn.textContent = `${D.brand.email} · Copy`;
        }, 2200);
      } catch {
        copyEmailBtn.textContent = D.brand.email;
      }
    });
  }

  // Global keyboard Escape + carousel arrows
  document.addEventListener("keydown", (e) => {
    const tag = (e.target && e.target.tagName) || "";
    const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    if (e.key === "Escape") {
      if (caseModal) caseModal.hidden = true;
      if (contactModal) contactModal.hidden = true;
      if (pmModal) pmModal.hidden = true;
      if (followModal) followModal.hidden = true;
      if (notifModal) notifModal.hidden = true;
      if (certModal) certModal.hidden = true;
    } else if (!isTyping && e.key === "ArrowRight") {
      activeWorkIndex = (activeWorkIndex + 1) % slides.length;
      updateCarouselTransforms();
    } else if (!isTyping && e.key === "ArrowLeft") {
      activeWorkIndex = (activeWorkIndex - 1 + slides.length) % slides.length;
      updateCarouselTransforms();
    }
  });

  // Initial sync + periodic poll for new project alerts across visitors
  refreshStateFromBackend(false);
  if (useServerApi) {
    setInterval(() => refreshStateFromBackend(true), 15000);
  }
})();
