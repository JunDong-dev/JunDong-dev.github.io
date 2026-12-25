(function () {
  "use strict";

  const root = document.documentElement;
  const versionToggle = document.getElementById("version-toggle");
  const prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---- Scroll reveal ---- */
  const revealEls = Array.from(document.querySelectorAll(".reveal"));
  function revealVisibleNow() {
    const vh = window.innerHeight || document.documentElement.clientHeight;
    revealEls.forEach((el) => {
      if (el.classList.contains("is-visible")) return;
      const rect = el.getBoundingClientRect();
      if (rect.top < vh * 0.98) {
        el.classList.add("is-visible");
      }
    });
  }

  if ("IntersectionObserver" in window) {
    const revealObs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            revealObs.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.02, rootMargin: "0px 0px 40px 0px" }
    );
    revealEls.forEach((el) => revealObs.observe(el));
    revealVisibleNow();
  } else {
    revealEls.forEach((el) => el.classList.add("is-visible"));
  }

  /* ---- Single active nav highlight & hero scroll progress ---- */
  const navLinks = Array.from(document.querySelectorAll(".nav-links a"));
  const sections = navLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);
  let heroScrollProgress = 0;

  navLinks.forEach((link) => {
    link.addEventListener("click", (e) => {
      const targetId = link.getAttribute("href");
      if (targetId === "#intro" && root.getAttribute("data-version") !== "fancy") {
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: "smooth" });
        if (history.replaceState) history.replaceState(null, "", "#intro");
      }
      const targetEl = document.querySelector(targetId);
      if (targetEl && targetEl.classList.contains("reveal")) {
        targetEl.classList.add("is-visible");
      }
    });
  });

  let scrollTicking = false;
  function updateOnScroll() {
    scrollTicking = false;
    revealVisibleNow();

    if (root.getAttribute("data-version") === "fancy") {
      const cover = Math.max(window.innerHeight * 0.92, 1);
      heroScrollProgress = Math.min(Math.max(window.scrollY / cover, 0), 1.2);
      root.style.setProperty("--hero-progress", heroScrollProgress.toFixed(4));
    } else {
      heroScrollProgress = 0;
      root.style.setProperty("--hero-progress", "0");
    }

    if (!sections.length) return;
    const scrollBottom =
      window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 40;
    let activeId = "#" + sections[0].id;
    if (scrollBottom) {
      activeId = "#" + sections[sections.length - 1].id;
    } else {
      const probeY = 240;
      for (const sec of sections) {
        if (sec.getBoundingClientRect().top <= probeY) {
          activeId = "#" + sec.id;
        }
      }
    }
    navLinks.forEach((a) => {
      a.classList.toggle("active", a.getAttribute("href") === activeId);
    });
  }

  window.addEventListener(
    "scroll",
    () => {
      if (!scrollTicking) {
        scrollTicking = true;
        window.requestAnimationFrame(updateOnScroll);
      }
    },
    { passive: true }
  );
  updateOnScroll();

  /* ---- Research category filter ---- */
  const pubFilterBtns = document.querySelectorAll("[data-pub-filter]");
  const paperCards = document.querySelectorAll(".paper-card");

  pubFilterBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const cat = btn.getAttribute("data-pub-filter");
      pubFilterBtns.forEach((b) => b.classList.toggle("active", b === btn));
      paperCards.forEach((card) => {
        const cardCat = card.getAttribute("data-category");
        const match = cat === "all" || cardCat === cat;
        card.classList.toggle("is-hidden", !match);
      });
    });
  });

  /* ---- BibTeX copy buttons ---- */
  document.querySelectorAll(".copy-citation").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const pre = btn.previousElementSibling;
      if (!pre) return;
      const text = pre.textContent.trim();
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied";
      } catch (_err) {
        const area = document.createElement("textarea");
        area.value = text;
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
        btn.textContent = "Copied";
      }
      setTimeout(() => {
        btn.textContent = "Copy";
      }, 1600);
    });
  });

  /* ---- Dynamic Infinite Scrolling Photo Stream (loaded from captions.json) ---- */
  const streamViewport = document.getElementById("photo-stream-viewport");
  const streamTrack = document.getElementById("photo-stream-track");
  const galleryToggleBtn = document.getElementById("gallery-toggle");
  const galleryPrevBtn = document.getElementById("gallery-prev");
  const galleryNextBtn = document.getElementById("gallery-next");

  const PHOTO_LIKES_API = "https://jundong-photo-likes.jundong-dev.workers.dev/api/likes";
  const PHOTO_LIKES_KEY = "jd-photo-likes-v1";
  const VISITOR_ID_KEY = "jd-visitor-id-v1";

  let likedPhotos = {};
  let likeCounts = {};
  const pendingLikeOps = new Set();

  function getOrCreateVisitorId() {
    try {
      const existing = localStorage.getItem(VISITOR_ID_KEY);
      if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) return existing;
    } catch (_err) {
      // Ignore storage read error
    }
    let id = "";
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      id = window.crypto.randomUUID().replace(/-/g, "");
    } else if (window.crypto && typeof window.crypto.getRandomValues === "function") {
      const buf = new Uint8Array(16);
      window.crypto.getRandomValues(buf);
      id = Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
    } else {
      id = `v_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e9).toString(36)}`;
    }
    try {
      localStorage.setItem(VISITOR_ID_KEY, id);
    } catch (_err) {
      // Ignore storage write error
    }
    return id;
  }

  const visitorId = getOrCreateVisitorId();

  try {
    const raw = localStorage.getItem(PHOTO_LIKES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") likedPhotos = parsed;
    }
  } catch (_err) {
    likedPhotos = {};
  }

  let triggerLikeSparkles = () => {};

  function savePhotoLikes() {
    try {
      localStorage.setItem(PHOTO_LIKES_KEY, JSON.stringify(likedPhotos));
    } catch (_err) {
      // Ignore storage quota / private mode errors
    }
  }

  function formatLikeCount(n) {
    const val = Math.max(0, Number(n) || 0);
    if (val >= 1000) {
      return `${(val / 1000).toFixed(val >= 10000 ? 0 : 1)}k`;
    }
    return String(val);
  }

  function applyLikeBtnState(btn, liked, count, animate) {
    if (!btn) return;
    const safeCount = Math.max(0, Number(count) || 0);
    btn.classList.toggle("is-liked", liked);
    btn.setAttribute("aria-pressed", String(liked));
    btn.setAttribute(
      "aria-label",
      liked ? `Unlike photo (${safeCount} likes)` : `Like photo (${safeCount} likes)`
    );
    const countEl = btn.querySelector(".like-count");
    if (countEl) countEl.textContent = formatLikeCount(safeCount);
    if (animate) {
      btn.classList.remove("is-popping");
      void btn.offsetWidth;
      btn.classList.add("is-popping");
    }
  }

  function syncPhotoLikeUI(file, animate) {
    const liked = Boolean(likedPhotos[file]);
    const count = Math.max(0, Number(likeCounts[file]) || 0);
    document
      .querySelectorAll(`.photo-like-btn[data-photo-file="${CSS.escape(file)}"]`)
      .forEach((btn) => applyLikeBtnState(btn, liked, count, animate));
  }

  function syncAllPhotoLikesUI() {
    document.querySelectorAll(".photo-like-btn[data-photo-file]").forEach((btn) => {
      const file = btn.getAttribute("data-photo-file");
      if (!file) return;
      applyLikeBtnState(btn, Boolean(likedPhotos[file]), likeCounts[file] || 0, false);
    });
  }

  async function refreshSharedLikes() {
    try {
      const url = `${PHOTO_LIKES_API}?visitor=${encodeURIComponent(visitorId)}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.counts && typeof data.counts === "object") {
        const nextCounts = {};
        Object.keys(data.counts).forEach((k) => {
          nextCounts[k] = Math.max(0, Number(data.counts[k]) || 0);
        });
        // Preserve in-flight optimistic updates until their POST settles
        pendingLikeOps.forEach((file) => {
          if (Object.prototype.hasOwnProperty.call(likeCounts, file)) {
            nextCounts[file] = likeCounts[file];
          }
        });
        likeCounts = nextCounts;
      }
      if (data && Array.isArray(data.liked)) {
        const serverLikedSet = new Set(data.liked);
        Object.keys(likedPhotos).forEach((k) => {
          if (!pendingLikeOps.has(k) && !serverLikedSet.has(k)) {
            delete likedPhotos[k];
          }
        });
        data.liked.forEach((k) => {
          if (!pendingLikeOps.has(k)) likedPhotos[k] = true;
        });
        savePhotoLikes();
      }
      syncAllPhotoLikesUI();
    } catch (_err) {
      // Silently ignore transient offline / network issues
    }
  }

  async function togglePhotoLike(file, originEvent) {
    if (!file || pendingLikeOps.has(file)) return;
    pendingLikeOps.add(file);

    const prevLiked = Boolean(likedPhotos[file]);
    const prevCount = Math.max(0, Number(likeCounts[file]) || 0);
    const nextLiked = !prevLiked;
    const optimisticCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));

    if (nextLiked) {
      likedPhotos[file] = true;
    } else {
      delete likedPhotos[file];
    }
    likeCounts[file] = optimisticCount;
    savePhotoLikes();
    syncPhotoLikeUI(file, nextLiked);

    if (nextLiked && originEvent) {
      let cx = originEvent.clientX;
      let cy = originEvent.clientY;
      if (!cx && !cy && originEvent.currentTarget) {
        const rect = originEvent.currentTarget.getBoundingClientRect();
        cx = rect.left + rect.width / 2;
        cy = rect.top + rect.height / 2;
      }
      if (cx || cy) triggerLikeSparkles(cx, cy);
    }

    try {
      const res = await fetch(PHOTO_LIKES_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          photoId: file,
          action: nextLiked ? "like" : "unlike",
          visitorId,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data && typeof data.likes === "number") {
          likeCounts[file] = Math.max(0, data.likes);
        }
        if (data && typeof data.liked === "boolean") {
          if (data.liked) {
            likedPhotos[file] = true;
          } else {
            delete likedPhotos[file];
          }
          savePhotoLikes();
        }
        syncPhotoLikeUI(file, false);
      }
    } catch (_err) {
      // Keep optimistic state locally if offline
    } finally {
      pendingLikeOps.delete(file);
    }
  }

  let galleryItems = [];
  let streamOffset = 0;
  let streamTargetNudge = 0;
  let streamPausedByUser = prefersReduced;
  let streamHoverPaused = false;
  let streamLastTs = 0;
  let streamAnimStarted = false;

  function buildPhotoCard(item, idx, isClone) {
    const caption = (item.caption || "").trim();
    const fig = document.createElement("figure");
    fig.className = caption ? "photo-card" : "photo-card no-caption";
    fig.setAttribute("data-photo-idx", String(idx));
    fig.setAttribute("data-caption", caption);
    if (isClone) {
      fig.setAttribute("aria-hidden", "true");
      fig.setAttribute("tabindex", "-1");
    } else {
      fig.setAttribute("tabindex", "0");
    }

    const wrap = document.createElement("div");
    wrap.className = "photo-card-img-wrap";
    const img = document.createElement("img");
    img.src = `./assets/gallery/${item.file}`;
    img.alt = caption || `Gallery photo ${idx + 1}`;
    img.loading = "lazy";
    wrap.appendChild(img);

    const likeBtn = document.createElement("button");
    likeBtn.className = "photo-like-btn";
    likeBtn.type = "button";
    likeBtn.setAttribute("data-photo-file", item.file);
    if (isClone) likeBtn.setAttribute("tabindex", "-1");
    likeBtn.innerHTML =
      '<svg class="heart-icon" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />' +
      "</svg>" +
      '<span class="like-count">0</span>';
    applyLikeBtnState(likeBtn, Boolean(likedPhotos[item.file]), likeCounts[item.file] || 0, false);
    wrap.appendChild(likeBtn);

    fig.appendChild(wrap);

    if (caption) {
      const cap = document.createElement("figcaption");
      cap.className = "art-caption";
      cap.textContent = caption;
      fig.appendChild(cap);
    }
    return fig;
  }

  function renderPhotoStream(items) {
    if (!streamTrack || !Array.isArray(items) || !items.length) return;
    galleryItems = items;
    streamTrack.innerHTML = "";
    items.forEach((item, idx) => streamTrack.appendChild(buildPhotoCard(item, idx, false)));
    items.forEach((item, idx) => streamTrack.appendChild(buildPhotoCard(item, idx, true)));
    if (!streamAnimStarted) {
      streamAnimStarted = true;
      window.requestAnimationFrame(stepPhotoStream);
    }
  }

  function updateGalleryToggleUI() {
    if (!galleryToggleBtn) return;
    galleryToggleBtn.textContent = streamPausedByUser ? "Play" : "Pause";
    galleryToggleBtn.setAttribute("aria-pressed", String(streamPausedByUser));
  }
  updateGalleryToggleUI();

  if (galleryToggleBtn) {
    galleryToggleBtn.addEventListener("click", () => {
      streamPausedByUser = !streamPausedByUser;
      updateGalleryToggleUI();
    });
  }

  if (galleryPrevBtn) {
    galleryPrevBtn.addEventListener("click", () => {
      streamTargetNudge -= 300;
    });
  }

  if (galleryNextBtn) {
    galleryNextBtn.addEventListener("click", () => {
      streamTargetNudge += 300;
    });
  }

  if (streamViewport) {
    streamViewport.addEventListener("mouseenter", () => {
      streamHoverPaused = true;
    });
    streamViewport.addEventListener("mouseleave", () => {
      streamHoverPaused = false;
    });
    streamViewport.addEventListener("focusin", () => {
      streamHoverPaused = true;
    });
    streamViewport.addEventListener("focusout", () => {
      streamHoverPaused = false;
    });
  }

  function stepPhotoStream(ts) {
    if (!streamTrack || !galleryItems.length) return;
    if (!streamLastTs) streamLastTs = ts;
    const dt = Math.min((ts - streamLastTs) / 1000, 0.05);
    streamLastTs = ts;

    const halfWidth = streamTrack.scrollWidth / 2;
    if (halfWidth > 0) {
      if (!streamPausedByUser && !streamHoverPaused) {
        streamOffset += 46 * dt;
      }
      if (Math.abs(streamTargetNudge) > 0.4) {
        const delta = streamTargetNudge * Math.min(1, dt * 8);
        streamOffset += delta;
        streamTargetNudge -= delta;
      }
      while (streamOffset >= halfWidth) streamOffset -= halfWidth;
      while (streamOffset < 0) streamOffset += halfWidth;
      streamTrack.style.transform = `translate3d(${-streamOffset.toFixed(2)}px, 0, 0)`;
    }
    window.requestAnimationFrame(stepPhotoStream);
  }

  if (streamTrack) {
    fetch("./assets/gallery/captions.json", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : []))
      .then((items) => {
        renderPhotoStream(items);
        refreshSharedLikes();
      })
      .catch(() => {});

    // Periodically sync shared global counts while the tab is visible
    window.setInterval(() => {
      if (!document.hidden) refreshSharedLikes();
    }, 15000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshSharedLikes();
    });
    window.addEventListener("focus", () => {
      refreshSharedLikes();
    });
  }

  /* ---- Lightbox (Photo Stream + Paper Figures + Lab Group Photos) ---- */
  const paperThumbs = Array.from(document.querySelectorAll(".paper-thumb"));
  const groupCards = Array.from(document.querySelectorAll(".group-photo-card"));
  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxCaption = document.getElementById("lightbox-caption");
  const lightboxCounter = document.getElementById("lightbox-counter");
  const lightboxLike = document.getElementById("lightbox-like");
  const lightboxClose = document.getElementById("lightbox-close");
  const lightboxPrev = document.getElementById("lightbox-prev");
  const lightboxNext = document.getElementById("lightbox-next");

  let currentPhotoIdx = 0;
  let galleryMode = true;

  function showPhoto(idx) {
    if (!galleryItems.length) return;
    currentPhotoIdx = (idx + galleryItems.length) % galleryItems.length;
    const item = galleryItems[currentPhotoIdx];
    const capText = (item.caption || "").trim();
    lightboxImg.src = `./assets/gallery/${item.file}`;
    lightboxImg.alt = capText || `Gallery photo ${currentPhotoIdx + 1}`;
    lightboxCaption.textContent = capText;
    lightboxCaption.style.display = capText ? "" : "none";
    lightboxCounter.textContent = `${currentPhotoIdx + 1} / ${galleryItems.length}`;
    if (lightboxLike) {
      lightboxLike.classList.remove("is-hidden");
      lightboxLike.setAttribute("data-photo-file", item.file);
      applyLikeBtnState(lightboxLike, Boolean(likedPhotos[item.file]), likeCounts[item.file] || 0, false);
    }
  }

  function openGalleryLightbox(idx) {
    galleryMode = true;
    lightboxPrev.classList.remove("is-hidden");
    lightboxNext.classList.remove("is-hidden");
    if (lightboxLike) lightboxLike.classList.remove("is-hidden");
    showPhoto(idx);
    lightbox.classList.add("is-open");
    lightbox.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function openSingleImageLightbox(img, caption) {
    galleryMode = false;
    lightboxPrev.classList.add("is-hidden");
    lightboxNext.classList.add("is-hidden");
    if (lightboxLike) {
      lightboxLike.classList.add("is-hidden");
      lightboxLike.removeAttribute("data-photo-file");
    }
    lightboxImg.src = img.src;
    lightboxImg.alt = img.alt;
    lightboxCaption.textContent = caption;
    lightboxCaption.style.display = caption ? "" : "none";
    lightboxCounter.textContent = "";
    lightbox.classList.add("is-open");
    lightbox.setAttribute("aria-hidden", "false");
    document.body.style.overflow = "hidden";
  }

  function closeLightbox() {
    lightbox.classList.remove("is-open");
    lightbox.setAttribute("aria-hidden", "true");
    document.body.style.overflow = "";
  }

  if (lightboxLike) {
    lightboxLike.addEventListener("click", (e) => {
      e.stopPropagation();
      const file = lightboxLike.getAttribute("data-photo-file");
      if (file) togglePhotoLike(file, e);
    });
  }

  if (streamTrack) {
    streamTrack.addEventListener("click", (e) => {
      const likeBtn = e.target.closest(".photo-like-btn");
      if (likeBtn) {
        e.stopPropagation();
        togglePhotoLike(likeBtn.getAttribute("data-photo-file"), e);
        return;
      }
      const card = e.target.closest(".photo-card");
      if (!card) return;
      const idx = parseInt(card.getAttribute("data-photo-idx") || "0", 10);
      openGalleryLightbox(idx);
    });
    streamTrack.addEventListener("keydown", (e) => {
      if (e.target.closest(".photo-like-btn")) return;
      if (e.key !== "Enter" && e.key !== " ") return;
      const card = e.target.closest(".photo-card");
      if (!card) return;
      e.preventDefault();
      const idx = parseInt(card.getAttribute("data-photo-idx") || "0", 10);
      openGalleryLightbox(idx);
    });
  }

  paperThumbs.forEach((thumb) => {
    const img = thumb.querySelector("img");
    if (!img) return;
    const caption = thumb.getAttribute("data-caption") || img.alt || "";
    thumb.addEventListener("click", () => openSingleImageLightbox(img, caption));
    thumb.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openSingleImageLightbox(img, caption);
      }
    });
  });

  groupCards.forEach((card) => {
    const img = card.querySelector("img");
    if (!img) return;
    const caption = card.getAttribute("data-caption") || img.alt || "";
    card.addEventListener("click", () => openSingleImageLightbox(img, caption));
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openSingleImageLightbox(img, caption);
      }
    });
  });

  lightboxClose.addEventListener("click", closeLightbox);
  lightboxPrev.addEventListener("click", (e) => {
    e.stopPropagation();
    if (galleryMode) showPhoto(currentPhotoIdx - 1);
  });
  lightboxNext.addEventListener("click", (e) => {
    e.stopPropagation();
    if (galleryMode) showPhoto(currentPhotoIdx + 1);
  });
  lightbox.addEventListener("click", (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  document.addEventListener("keydown", (e) => {
    if (!lightbox.classList.contains("is-open")) return;
    if (e.key === "Escape") closeLightbox();
    if (galleryMode && e.key === "ArrowLeft") showPhoto(currentPhotoIdx - 1);
    if (galleryMode && e.key === "ArrowRight") showPhoto(currentPhotoIdx + 1);
  });

  /* =====================================================================
     3D Falling-Sand Photo Waterfall (Pure Zero-Dependency WebGL)
     Inspired by ruihong04.github.io, harmonized with Alpine Slate theme
     ===================================================================== */
  const heroCanvas = document.getElementById("scene-canvas");
  let sandHero = null;

  function createMat4Perspective(fovRad, aspect, near, far, xShift) {
    const f = 1.0 / Math.tan(fovRad / 2);
    const nf = 1 / (near - far);
    return new Float32Array([
      f / aspect, 0, 0, 0,
      0, f, 0, 0,
      xShift, 0, (far + near) * nf, -1,
      0, 0, 2 * far * near * nf, 0,
    ]);
  }

  function createMat4LookAt(eye, target, up) {
    let zx = eye[0] - target[0];
    let zy = eye[1] - target[1];
    let zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len; zy /= len; zz /= len;

    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len; xy /= len; xz /= len;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    return new Float32Array([
      xx, yx, zx, 0,
      xy, yy, zy, 0,
      xz, yz, zz, 0,
      -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
      -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
      -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
      1,
    ]);
  }

  function createSandHero(canvas) {
    const gl =
      canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "high-performance" }) ||
      canvas.getContext("experimental-webgl", { alpha: true, antialias: false });
    if (!gl) return null;

    const vsSource = `
      precision highp float;
      attribute vec2 aUV;
      attribute vec2 aSeed;

      uniform mat4 uView;
      uniform mat4 uProj;
      uniform float uTime;
      uniform float uScroll;
      uniform float uPointBase;
      uniform float uPixelRatio;
      uniform float uRibbonScale;
      uniform float uRibbonOffsetY;
      uniform vec2 uPointer;
      uniform float uPointerStrength;
      uniform float uBloomPass;
      uniform sampler2D uAtlas;

      varying vec3 vColor;
      varying float vAlpha;
      varying float vGlint;
      varying float vPhaseIn;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        // Serene laminar galactic current: core flows slightly smoother/faster than outer halo
        float across = (aUV.x - 0.5) * 2.0; // [-1, 1]
        float edgeDist = abs(across);
        float fallSpeed = 0.016 * (1.0 - 0.20 * edgeDist * edgeDist);
        float phase = aUV.y - uTime * fallSpeed;
        float drop = fract(phase);

        // Smooth continuous sampling along the centered Milky Way star river
        float beltV = fract(0.46 - (uTime * fallSpeed + drop) * 0.50);
        vec3 tex = texture2D(uAtlas, vec2(aUV.x, beltV)).rgb;
        float lum = dot(tex, vec3(0.299, 0.587, 0.114));

        // Ultra-subtle starlight halo ONLY on rare peak stars so highlights never blow out
        if (uBloomPass > 0.5 && (lum < 0.62 || aSeed.y < 0.86)) {
          gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          gl_PointSize = 0.0;
          vColor = tex;
          vAlpha = 0.0;
          vGlint = 0.0;
          vPhaseIn = 0.0;
          return;
        }

        // Fixed per-star organic offset (laminar streamlines — zero boiling or squirming!)
        float n1 = noise2(vec2(aUV.x * 9.0 + aSeed.x * 5.0, aUV.y * 7.0 + aSeed.y * 3.0)) - 0.5;
        float n2 = noise2(vec2(aUV.x * 7.0 + aSeed.y * 4.0, aUV.y * 9.0 + aSeed.x * 5.0)) - 0.5;

        // One grand, stately, stationary cosmic arc (NO peristalsis / NO traveling wiggles!)
        float riverCurveX = sin(drop * 2.65 - 0.55) * 2.05;
        float widthProfile = mix(10.8, 8.0, smoothstep(0.12, 0.92, drop));
        float crossU = across * (widthProfile * 0.5);

        // Smooth, monotonic 3D spiral-arm banking (no back-and-forth twisting)
        float bankAngle = (drop - 0.45) * 0.34;
        float cosB = cos(bankAngle);
        float sinB = sin(bankAngle);

        // Pure sweeping celestial elevation arch (no sinusoidal humps or bulges)
        float archZ = pow(drop, 2.35) * 6.2;

        // Soft 3D thickness & gentle nebulous outer-halo scatter along smooth streamlines
        float haloScatter = pow(edgeDist, 2.75);
        float lx = riverCurveX + crossU * cosB + n1 * (0.18 + haloScatter * 1.0) + (aSeed.x - 0.5) * haloScatter * 1.1;
        float ly = (drop - 0.5) * 15.8 + (aSeed.y - 0.5) * (0.16 + haloScatter * 0.6);
        float lz = archZ + crossU * sinB + n2 * (0.18 + haloScatter * 0.8) + (aSeed.y - 0.5) * (0.22 + haloScatter * 0.68);

        // Upper cosmic inflow gently fading in from deep upper space
        float phaseIn = smoothstep(0.78, 1.0, drop);
        lx += n1 * pow(phaseIn, 1.7) * 0.85;
        lz += pow(phaseIn, 2.2) * 1.8 + n2 * pow(phaseIn, 1.6) * 0.55;

        // Tight, subtle interactive pointer cosmic swirl
        vec2 toPtr = vec2(lx, ly) - uPointer;
        float ptrDist = length(toPtr);
        float ptrInf = exp(-ptrDist * ptrDist / 0.48) * uPointerStrength * (1.0 - smoothstep(0.38, 0.96, uScroll));
        vec2 pushDir = ptrDist > 0.001 ? (toPtr / ptrDist) : vec2(0.0, 1.0);
        lx += pushDir.x * ptrInf * 0.34;
        ly += pushDir.y * ptrInf * 0.24;
        lz += (aSeed.y - 0.4) * ptrInf * 0.42;

        // Apply golden-ratio group scale & smooth scroll glide (stationary grand cosmos, zero sway)
        float s = uRibbonScale - 0.03 * uScroll;
        float wx = lx * s - 0.35 * uScroll;
        float wy = ly * s + uRibbonOffsetY + 0.18 * uScroll;
        float wz = lz * s;

        vec4 mvPos = uView * vec4(wx, wy, wz, 1.0);
        gl_Position = uProj * mvPos;

        float pScale = mix(0.62, 1.26, aSeed.x);
        float dist = max(-mvPos.z, 1.2);
        float bloomMul = uBloomPass > 0.5 ? 2.1 : 1.0;
        float ptSize = (uPointBase * pScale * bloomMul * uPixelRatio) / dist;
        gl_PointSize = clamp(ptSize, 0.9, uBloomPass > 0.5 ? 11.0 : 6.4);

        // Organic feathered river banks — generous continuous core with soft nebulous edges
        float bankFeather = 1.0 - smoothstep(0.56 + n1 * 0.16, 1.0, edgeDist);
        // Keep sparse scattered starlight points outside the main ribbon for natural cosmic depth
        float outerStar = step(0.82, aSeed.x) * (1.0 - smoothstep(0.74, 1.0, edgeDist)) * 0.78;
        float edgeX = max(bankFeather, outerStar);

        float edgeTop = smoothstep(1.0, 0.88, drop);
        float edgeBot = smoothstep(0.0, 0.10, drop);
        float scrollFade = 1.0 - smoothstep(0.48, 1.05, uScroll);

        // Delicate twinkling starlight glints
        float sparkleWave = sin(uTime * 1.8 + aSeed.x * 42.0 + aSeed.y * 29.0 + drop * 18.0);
        vGlint = pow(max(sparkleWave, 0.0), 26.0) * (0.22 + 0.78 * smoothstep(0.24, 0.88, lum));
        vColor = tex;
        vAlpha = edgeX * edgeTop * edgeBot * scrollFade * mix(0.76, 1.0, aSeed.y);
        vPhaseIn = phaseIn;
      }
    `;

    const fsSource = `
      precision highp float;
      uniform float uBloomPass;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vGlint;
      varying float vPhaseIn;

      void main() {
        vec2 c = gl_PointCoord - vec2(0.5);
        float r2 = dot(c, c);
        if (r2 > 0.25) discard;

        float lum = dot(vColor, vec3(0.299, 0.587, 0.114));
        vec3 sat = clamp(mix(vec3(lum), vColor, 1.42), 0.0, 1.0);

        if (uBloomPass > 0.5) {
          // Whisper-soft starlight halo only on peak stars (zero white blowout!)
          float halo = pow(smoothstep(0.25, 0.0, r2), 2.4);
          float pulse = 0.65 + 0.35 * vGlint;
          vec3 tint = mix(sat, vec3(0.72, 0.86, 1.0), 0.38);
          gl_FragColor = vec4(tint, vAlpha * halo * pulse * 0.09);
          return;
        }

        float soft = smoothstep(0.25, 0.06, r2);

        // Filmic tone-mapped cosmic river (NormalBlending -> ZERO additive white blowout!)
        // Preserves deep obsidian dust lanes, velvety sapphire cosmos, warm amber core & rose-magenta nebulae
        vec3 filmic = sat / (vec3(1.0) + sat * 0.28);
        float warmMask = smoothstep(0.02, 0.20, vColor.r - vColor.b);
        vec3 graded = mix(
          mix(vec3(0.07, 0.12, 0.23), filmic * 1.14, smoothstep(0.02, 0.44, lum)),
          mix(filmic * 1.08, vec3(0.95, 0.68, 0.36), smoothstep(0.45, 0.96, lum) * 0.26),
          warmMask
        );
        vec3 col = graded + vec3(0.78, 0.90, 1.05) * vGlint * 0.32;
        // Continuous lush cosmic density across the full river (no dark empty gaps!)
        float alpha = vAlpha * soft * mix(0.62, 0.92, smoothstep(0.05, 0.54, lum));
        gl_FragColor = vec4(col, alpha);
      }
    `;

    function compile(type, src) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        console.error("Shader compile error:", gl.getShaderInfoLog(s));
        gl.deleteShader(s);
        return null;
      }
      return s;
    }

    const vs = compile(gl.VERTEX_SHADER, vsSource);
    const fs = compile(gl.FRAGMENT_SHADER, fsSource);
    if (!vs || !fs) return null;

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error("Program link error:", gl.getProgramInfoLog(program));
      return null;
    }

    // Exact ruihong04.github.io particle grid density (390,150 desktop / 163,350 mobile)
    const isMobile = window.innerWidth <= 820 || (window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    const cols = isMobile ? 330 : 510;
    const rows = isMobile ? 495 : 765;
    const count = cols * rows;

    const data = new Float32Array(count * 4);
    let p = 0;
    let rng = 20260404;
    function nextRand() {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return rng / 4294967296;
    }
    for (let r = 0; r < rows; r++) {
      const vBase = (r + 0.5) / rows;
      for (let c = 0; c < cols; c++) {
        const uBase = (c + 0.5) / cols;
        data[p++] = Math.min(Math.max(uBase + (nextRand() - 0.5) / cols, 0.001), 0.999);
        data[p++] = vBase + (nextRand() - 0.5) / rows;
        data[p++] = nextRand();
        data[p++] = nextRand();
      }
    }

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);

    const locUV = gl.getAttribLocation(program, "aUV");
    const locSeed = gl.getAttribLocation(program, "aSeed");
    const uView = gl.getUniformLocation(program, "uView");
    const uProj = gl.getUniformLocation(program, "uProj");
    const uTime = gl.getUniformLocation(program, "uTime");
    const uScroll = gl.getUniformLocation(program, "uScroll");
    const uPointBase = gl.getUniformLocation(program, "uPointBase");
    const uPixelRatio = gl.getUniformLocation(program, "uPixelRatio");
    const uRibbonScale = gl.getUniformLocation(program, "uRibbonScale");
    const uRibbonOffsetY = gl.getUniformLocation(program, "uRibbonOffsetY");
    const uPointer = gl.getUniformLocation(program, "uPointer");
    const uPointerStrength = gl.getUniformLocation(program, "uPointerStrength");
    const uBloomPass = gl.getUniformLocation(program, "uBloomPass");
    const uAtlas = gl.getUniformLocation(program, "uAtlas");

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    // Paint an immediate alpine fallback gradient while images load
    const fallbackCanvas = document.createElement("canvas");
    fallbackCanvas.width = 1024;
    fallbackCanvas.height = 2048;
    const fctx = fallbackCanvas.getContext("2d");
    const grad = fctx.createLinearGradient(0, 0, 1024, 2048);
    grad.addColorStop(0, "#176697");
    grad.addColorStop(0.25, "#3b82c4");
    grad.addColorStop(0.5, "#d97742");
    grad.addColorStop(0.75, "#1f634b");
    grad.addColorStop(1, "#176697");
    fctx.fillStyle = grad;
    fctx.fillRect(0, 0, 1024, 2048);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fallbackCanvas);

    // Align the diagonal Milky Way core vertically down the center of the atlas, then pair upright + mirrored
    // with soft crossfades so the galactic core NEVER drifts into the feathered edges or leaves empty gaps!
    const galaxyImg = new Image();
    galaxyImg.onload = () => {
      const W = 1024;
      const H = 2048;
      const atlas = document.createElement("canvas");
      atlas.width = W;
      atlas.height = H;
      const actx = atlas.getContext("2d");
      const halfH = H / 2;

      function drawCenteredBand(ctx2, img, yTop, drawH, flipY) {
        ctx2.save();
        ctx2.beginPath();
        ctx2.rect(0, yTop, W, drawH);
        ctx2.clip();
        ctx2.translate(W * 0.5, yTop + drawH * 0.5);
        if (flipY) ctx2.scale(1, -1);
        // Rotate clockwise +23° so the diagonal Milky Way band (top-left -> bottom-right) stands straight down x = 50%
        ctx2.rotate((23 * Math.PI) / 180);
        const scale = Math.max(W / img.width, drawH / img.height) * 1.48;
        const dw = img.width * scale;
        const dh = img.height * scale;
        ctx2.drawImage(img, -dw * 0.5, -dh * 0.5, dw, dh);
        ctx2.restore();
      }

      drawCenteredBand(actx, galaxyImg, 0, halfH, false);
      drawCenteredBand(actx, galaxyImg, halfH, halfH, true);

      // Softly feather the center & wrap seams to eliminate any subtle seam line
      const seamH = 96;
      const tmp = document.createElement("canvas");
      tmp.width = W;
      tmp.height = seamH * 2;
      const tctx = tmp.getContext("2d");
      drawCenteredBand(tctx, galaxyImg, -halfH + seamH, halfH, false);
      tctx.globalCompositeOperation = "destination-in";
      const g1 = tctx.createLinearGradient(0, 0, 0, seamH * 2);
      g1.addColorStop(0, "rgba(0,0,0,0)");
      g1.addColorStop(0.5, "rgba(0,0,0,0.5)");
      g1.addColorStop(1, "rgba(0,0,0,0)");
      tctx.fillStyle = g1;
      tctx.fillRect(0, 0, W, seamH * 2);
      tctx.globalCompositeOperation = "source-over";
      actx.drawImage(tmp, 0, halfH - seamH);

      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
      canvas.classList.add("is-ready");
    };
    galaxyImg.src = "./assets/hero-galaxy.jpg";

    let running = false;
    let rafId = null;
    let startTime = 0;
    let width = 1;
    let height = 1;
    let dpr = 1;
    let ptrTargetX = 0;
    let ptrTargetY = 0;
    let ptrX = 0;
    let ptrY = 0;
    let ptrStrength = 0;
    let ptrTargetStrength = 0;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, isMobile ? 1.5 : 2.0);
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
    }

    function onPointerMove(e) {
      const nx = e.clientX / Math.max(window.innerWidth, 1);
      const ny = e.clientY / Math.max(window.innerHeight, 1);
      const narrow = window.innerWidth <= 820;
      const centerShift = narrow ? 0.54 : 0.68;
      ptrTargetX = (nx - centerShift) * 14.0;
      ptrTargetY = (0.52 - ny) * 15.0;
      ptrTargetStrength = 1.0;
    }

    function onPointerLeave() {
      ptrTargetStrength = 0.0;
    }

    function render(now) {
      if (!running) return;
      if (!startTime) startTime = now;
      const elapsed = prefersReduced ? 3.2 : (now - startTime) * 0.001;

      ptrX += (ptrTargetX - ptrX) * 0.1;
      ptrY += (ptrTargetY - ptrY) * 0.1;
      ptrStrength += (ptrTargetStrength - ptrStrength) * 0.08;

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);

      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.enableVertexAttribArray(locUV);
      gl.vertexAttribPointer(locUV, 2, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(locSeed);
      gl.vertexAttribPointer(locSeed, 2, gl.FLOAT, false, 16, 8);

      const narrow = width <= 820;
      const aspect = width / Math.max(height, 1);
      const fov = (narrow ? 52 : 50) * (Math.PI / 180);
      // Graceful curving cosmic river sweeping across the right golden-ratio region
      const xShift = narrow ? -0.06 : -0.25;
      const ribbonScale = narrow ? 0.52 : 0.65;
      const ribbonOffsetY = narrow ? -0.9 : -1.25;
      const eye = narrow ? [0.0, -8.8, 3.6] : [0.0, -8.35, 3.35];
      const target = narrow ? [0.0, 0.0, 0.8] : [0.0, 0.15, 0.85];

      const view = createMat4LookAt(eye, target, [0, 0, 1]);
      const proj = createMat4Perspective(fov, aspect, 0.2, 80.0, xShift);
      const ptBase = Math.min(Math.max(44 * Math.sqrt(100000 / count) * (height / 1080), 15.0), 32.0);

      gl.uniformMatrix4fv(uView, false, view);
      gl.uniformMatrix4fv(uProj, false, proj);
      gl.uniform1f(uTime, elapsed);
      gl.uniform1f(uScroll, heroScrollProgress);
      gl.uniform1f(uPointBase, ptBase);
      gl.uniform1f(uPixelRatio, dpr);
      gl.uniform1f(uRibbonScale, ribbonScale);
      gl.uniform1f(uRibbonOffsetY, ribbonOffsetY);
      gl.uniform2f(uPointer, ptrX, ptrY);
      gl.uniform1f(uPointerStrength, ptrStrength);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(uAtlas, 0);

      // Main cosmic river pass uses filmic NormalBlending so highlights NEVER blow out to white
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(uBloomPass, 0.0);
      gl.drawArrays(gl.POINTS, 0, count);

      // Whisper-soft starlight halo pass on sparse peak stars
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.uniform1f(uBloomPass, 1.0);
      gl.drawArrays(gl.POINTS, 0, count);

      if (!prefersReduced) {
        rafId = window.requestAnimationFrame(render);
      }
    }

    return {
      start() {
        if (running) return;
        running = true;
        resize();
        window.addEventListener("resize", resize);
        window.addEventListener("pointermove", onPointerMove);
        window.addEventListener("pointerleave", onPointerLeave);
        canvas.classList.add("is-ready");
        rafId = window.requestAnimationFrame(render);
      },
      stop() {
        running = false;
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        window.removeEventListener("resize", resize);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerleave", onPointerLeave);
      },
    };
  }

  /* ---- Concise / Fancy version toggle (guarded if button removed) ---- */
  function setVersion(version) {
    root.setAttribute("data-version", version);
    const isFancy = version === "fancy";
    if (versionToggle) {
      versionToggle.textContent = isFancy ? "Concise version" : "Fancy version";
      versionToggle.setAttribute("aria-pressed", String(isFancy));
    }
    if (isFancy) {
      if (history.replaceState) history.replaceState(null, "", "#top");
      window.scrollTo({ top: 0, behavior: "smooth" });
      if (!sandHero && heroCanvas) {
        sandHero = createSandHero(heroCanvas);
      }
      if (sandHero) sandHero.start();
    } else {
      if (sandHero) sandHero.stop();
      heroScrollProgress = 0;
      root.style.setProperty("--hero-progress", "0");
    }
    updateOnScroll();
  }

  if (versionToggle) {
    versionToggle.addEventListener("click", () => {
      const current = root.getAttribute("data-version");
      setVersion(current === "fancy" ? "concise" : "fancy");
    });
  }

  // Auto-start 3D fireworks falling sand hero when Fancy is the default landing mode
  if (root.getAttribute("data-version") === "fancy" && heroCanvas) {
    sandHero = createSandHero(heroCanvas);
    if (sandHero) sandHero.start();
    updateOnScroll();
  }

  /* =====================================================================
     Handwritten "Jun" Pen-Stroke Entrance Animation
     ===================================================================== */
  if (!prefersReduced) {
    const wordmarkPaths = Array.from(document.querySelectorAll(".hero-wordmark path"));
    const delays = [140, 560, 900];
    const durations = [520, 440, 480];
    wordmarkPaths.forEach((pathEl, idx) => {
      const len = pathEl.getTotalLength();
      pathEl.style.strokeDasharray = `${len} ${len}`;
      pathEl.style.strokeDashoffset = `${len}`;
      pathEl.getBoundingClientRect();
      pathEl.style.transition = `stroke-dashoffset ${durations[idx] || 460}ms cubic-bezier(0.32, 0.08, 0.24, 1) ${delays[idx] || 0}ms`;
      window.requestAnimationFrame(() => {
        pathEl.style.strokeDashoffset = "0";
      });
    });
  }

  /* =====================================================================
     Hero Ambient Starfield, Drifting Golden Embers & Gentle Distant Fireworks
     (Automatically pauses once scrolled past hero to save CPU)
     ===================================================================== */
  const ambientCanvas = document.getElementById("hero-ambient");
  const ambientCtx = ambientCanvas ? ambientCanvas.getContext("2d") : null;
  if (ambientCanvas && ambientCtx && !prefersReduced) {
    let aW = 0;
    let aH = 0;
    let aDpr = 1;
    let aTime = 0;
    let lastFwSpawn = 0;

    const stars = Array.from({ length: 76 }, () => ({
      x: Math.random(),
      y: Math.random() * 0.88,
      r: 0.6 + Math.random() * 1.45,
      phase: Math.random() * Math.PI * 2,
      speed: 0.7 + Math.random() * 1.6,
      glint: Math.random() > 0.78,
      hue: Math.random() > 0.68 ? "#fde68a" : Math.random() > 0.45 ? "#bae6fd" : "#e9d5ff",
    }));

    const embers = Array.from({ length: 36 }, () => ({
      x: 0.28 + Math.random() * 0.68,
      y: Math.random(),
      vx: (Math.random() - 0.5) * 0.00018,
      vy: 0.00028 + Math.random() * 0.00048,
      r: 0.9 + Math.random() * 1.7,
      phase: Math.random() * Math.PI * 2,
      color: Math.random() > 0.4 ? "#fbbf24" : Math.random() > 0.5 ? "#f472b6" : "#7dd3fc",
    }));

    const meteors = [];

    function resizeAmbient() {
      aDpr = Math.min(window.devicePixelRatio || 1, 2);
      aW = ambientCanvas.clientWidth || window.innerWidth;
      aH = ambientCanvas.clientHeight || window.innerHeight;
      ambientCanvas.width = Math.max(1, Math.floor(aW * aDpr));
      ambientCanvas.height = Math.max(1, Math.floor(aH * aDpr));
      ambientCtx.setTransform(aDpr, 0, 0, aDpr, 0, 0);
    }
    resizeAmbient();
    window.addEventListener("resize", resizeAmbient);

    function spawnShootingStar() {
      const startX = (0.08 + Math.random() * 0.78) * aW;
      const startY = (0.06 + Math.random() * 0.34) * aH;
      const angle = (0.48 + Math.random() * 0.24) * Math.PI * 0.5;
      const speed = 7.5 + Math.random() * 5.0;
      const colors = ["#e0f2fe", "#fde68a", "#ddd6fe", "#bae6fd"];
      meteors.push({
        x: startX,
        y: startY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 76 + Math.random() * 68,
        life: 1.0,
        decay: 0.018 + Math.random() * 0.01,
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    }

    function stepAmbient(now) {
      window.requestAnimationFrame(stepAmbient);
      if (document.hidden || heroScrollProgress > 0.96) return;

      aTime += 0.016;
      ambientCtx.clearRect(0, 0, aW, aH);

      // 1. Twinkling stars
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(aTime * s.speed + s.phase));
        const sx = s.x * aW;
        const sy = s.y * aH;
        const alpha = 0.85 * tw;

        ambientCtx.fillStyle = s.hue;
        ambientCtx.globalAlpha = alpha;
        ambientCtx.beginPath();
        ambientCtx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ambientCtx.fill();

        if (s.glint && tw > 0.78) {
          const arm = s.r * 3.6 * tw;
          ambientCtx.strokeStyle = s.hue;
          ambientCtx.globalAlpha = alpha * 0.55;
          ambientCtx.lineWidth = 0.8;
          ambientCtx.beginPath();
          ambientCtx.moveTo(sx - arm, sy);
          ambientCtx.lineTo(sx + arm, sy);
          ambientCtx.moveTo(sx, sy - arm);
          ambientCtx.lineTo(sx, sy + arm);
          ambientCtx.stroke();
        }
      }

      // 2. Drifting golden ember dust
      ambientCtx.globalCompositeOperation = "lighter";
      for (let i = 0; i < embers.length; i++) {
        const e = embers[i];
        e.x += e.vx + Math.sin(aTime * 0.9 + e.phase) * 0.00014;
        e.y += e.vy;
        if (e.y > 1.04) {
          e.y = -0.03;
          e.x = 0.28 + Math.random() * 0.68;
        }
        const ex = e.x * aW;
        const ey = e.y * aH;
        const flicker = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(aTime * 2.4 + e.phase));
        ambientCtx.globalAlpha = 0.62 * flicker;
        ambientCtx.fillStyle = e.color;
        ambientCtx.beginPath();
        ambientCtx.arc(ex, ey, e.r, 0, Math.PI * 2);
        ambientCtx.fill();
      }

      // 3. Graceful shooting stars gliding across the starry night sky
      if (heroScrollProgress < 0.35 && now - lastFwSpawn > 3400) {
        lastFwSpawn = now;
        spawnShootingStar();
      }

      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.x += m.vx;
        m.y += m.vy;
        m.life -= m.decay;
        if (m.life <= 0) {
          meteors.splice(i, 1);
          continue;
        }
        const spd = Math.hypot(m.vx, m.vy) || 1;
        const tailX = m.x - (m.vx / spd) * m.len * m.life;
        const tailY = m.y - (m.vy / spd) * m.len * m.life;

        const grad = ambientCtx.createLinearGradient(m.x, m.y, tailX, tailY);
        grad.addColorStop(0, m.color);
        grad.addColorStop(1, "rgba(255, 255, 255, 0)");

        ambientCtx.strokeStyle = grad;
        ambientCtx.globalAlpha = m.life * 0.9;
        ambientCtx.lineWidth = 1.8;
        ambientCtx.lineCap = "round";
        ambientCtx.beginPath();
        ambientCtx.moveTo(m.x, m.y);
        ambientCtx.lineTo(tailX, tailY);
        ambientCtx.stroke();

        ambientCtx.fillStyle = "#ffffff";
        ambientCtx.globalAlpha = m.life * 0.95;
        ambientCtx.beginPath();
        ambientCtx.arc(m.x, m.y, 1.8, 0, Math.PI * 2);
        ambientCtx.fill();
      }

      ambientCtx.globalAlpha = 1;
      ambientCtx.globalCompositeOperation = "source-over";
    }

    // Trigger an inviting shooting star right after "Jun" finishes writing
    setTimeout(() => {
      if (heroScrollProgress < 0.35 && !document.hidden) {
        lastFwSpawn = performance.now();
        spawnShootingStar();
      }
    }, 1450);

    window.requestAnimationFrame(stepAmbient);
  }

  /* =====================================================================
     Mouse-Click Fireworks & 5-Minute Stay Celebration Easter Egg
     ===================================================================== */
  const fwCanvas = document.getElementById("click-fireworks");
  const fwCtx = fwCanvas ? fwCanvas.getContext("2d") : null;
  let triggerCelebrationFireworks = () => {};

  if (fwCanvas && fwCtx && !prefersReduced) {
    let fwW = 0;
    let fwH = 0;
    let fwDpr = 1;
    let fwRunning = false;
    const sparks = [];
    const rings = [];

    const fwPalette = ["#fde68a", "#fbbf24", "#fb7185", "#38bdf8", "#c084fc", "#f59e0b", "#6ee7b7"];

    function resizeFw() {
      fwDpr = Math.min(window.devicePixelRatio || 1, 2);
      fwW = window.innerWidth;
      fwH = window.innerHeight;
      fwCanvas.width = Math.max(1, Math.floor(fwW * fwDpr));
      fwCanvas.height = Math.max(1, Math.floor(fwH * fwDpr));
      fwCtx.setTransform(fwDpr, 0, 0, fwDpr, 0, 0);
    }
    resizeFw();
    window.addEventListener("resize", resizeFw);

    function spawnFirework(x, y, grand = false) {
      const primary = fwPalette[Math.floor(Math.random() * fwPalette.length)];
      const secondary = fwPalette[(Math.floor(Math.random() * (fwPalette.length - 1)) + 1) % fwPalette.length];

      rings.push({
        x,
        y,
        r: 4,
        maxR: (grand ? 74 : 44) + Math.random() * (grand ? 28 : 14),
        alpha: grand ? 0.85 : 0.7,
        color: primary,
      });

      // Outer chrysanthemum burst
      const outerCount = grand ? 48 : 30;
      const baseSpeed = grand ? 3.1 : 2.2;
      const spreadSpeed = grand ? 4.4 : 3.1;
      for (let i = 0; i < outerCount; i++) {
        const angle = (Math.PI * 2 * i) / outerCount + (Math.random() - 0.5) * 0.18;
        const speed = baseSpeed + Math.random() * spreadSpeed;
        sparks.push({
          x,
          y,
          px: x,
          py: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1.0,
          decay: (grand ? 0.011 : 0.015) + Math.random() * 0.01,
          size: (grand ? 2.3 : 1.9) + Math.random() * 1.6,
          color: i % 3 === 0 ? secondary : primary,
          twinkle: Math.random() * Math.PI * 2,
        });
      }

      // Inner delicate shimmer ring
      const innerCount = grand ? 20 : 14;
      for (let i = 0; i < innerCount; i++) {
        const angle = (Math.PI * 2 * i) / innerCount + Math.random() * 0.26;
        const speed = (grand ? 1.3 : 0.95) + Math.random() * (grand ? 2.0 : 1.45);
        sparks.push({
          x,
          y,
          px: x,
          py: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1.0,
          decay: (grand ? 0.016 : 0.022) + Math.random() * 0.01,
          size: (grand ? 1.7 : 1.4) + Math.random() * 1.1,
          color: "#fffbeb",
          twinkle: Math.random() * Math.PI * 2,
        });
      }

      if (!fwRunning) {
        fwRunning = true;
        window.requestAnimationFrame(stepFireworks);
      }
    }

    function stepFireworks() {
      fwCtx.clearRect(0, 0, fwW, fwH);
      fwCtx.globalCompositeOperation = "lighter";

      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        ring.r += (ring.maxR - ring.r) * 0.16;
        ring.alpha -= 0.028;
        if (ring.alpha <= 0) {
          rings.splice(i, 1);
          continue;
        }
        fwCtx.beginPath();
        fwCtx.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2);
        fwCtx.strokeStyle = ring.color;
        fwCtx.globalAlpha = ring.alpha * 0.45;
        fwCtx.lineWidth = 1.5;
        fwCtx.stroke();
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.px = s.x;
        s.py = s.y;
        s.vx *= 0.948;
        s.vy = s.vy * 0.948 + 0.055;
        s.x += s.vx;
        s.y += s.vy;
        s.life -= s.decay;
        s.twinkle += 0.35;

        if (s.life <= 0) {
          sparks.splice(i, 1);
          continue;
        }

        const flicker = 0.72 + 0.28 * Math.sin(s.twinkle);
        const alpha = Math.max(0, Math.min(1, s.life * flicker));

        // Delicate glowing spark tail
        fwCtx.beginPath();
        fwCtx.moveTo(s.px, s.py);
        fwCtx.lineTo(s.x, s.y);
        fwCtx.strokeStyle = s.color;
        fwCtx.globalAlpha = alpha * 0.72;
        fwCtx.lineWidth = s.size * 0.85;
        fwCtx.lineCap = "round";
        fwCtx.stroke();

        // Crisp glowing spark head
        fwCtx.beginPath();
        fwCtx.arc(s.x, s.y, s.size * (0.55 + 0.45 * s.life), 0, Math.PI * 2);
        fwCtx.fillStyle = s.color;
        fwCtx.globalAlpha = alpha;
        fwCtx.fill();
      }

      fwCtx.globalAlpha = 1;
      fwCtx.globalCompositeOperation = "source-over";

      if (sparks.length > 0 || rings.length > 0) {
        window.requestAnimationFrame(stepFireworks);
      } else {
        fwRunning = false;
      }
    }

    // Choreographed multi-wave celebratory firework show framing the viewport
    triggerCelebrationFireworks = function () {
      const shots = [
        { delay: 0, x: 0.22, y: 0.28 },
        { delay: 160, x: 0.78, y: 0.26 },
        { delay: 360, x: 0.50, y: 0.18 },
        { delay: 620, x: 0.16, y: 0.52 },
        { delay: 780, x: 0.84, y: 0.50 },
        { delay: 1050, x: 0.32, y: 0.22 },
        { delay: 1220, x: 0.68, y: 0.24 },
        { delay: 1520, x: 0.20, y: 0.36 },
        { delay: 1700, x: 0.80, y: 0.34 },
        { delay: 2020, x: 0.42, y: 0.17 },
        { delay: 2200, x: 0.58, y: 0.19 },
        { delay: 2560, x: 0.18, y: 0.64 },
        { delay: 2740, x: 0.82, y: 0.62 },
        { delay: 3120, x: 0.30, y: 0.26 },
        { delay: 3320, x: 0.70, y: 0.26 },
        { delay: 3680, x: 0.50, y: 0.22 },
      ];
      shots.forEach((shot) => {
        window.setTimeout(() => {
          const jitterX = (Math.random() - 0.5) * 0.05;
          const jitterY = (Math.random() - 0.5) * 0.04;
          spawnFirework(
            Math.max(48, Math.min(fwW - 48, (shot.x + jitterX) * fwW)),
            Math.max(48, Math.min(fwH - 48, (shot.y + jitterY) * fwH)),
            true
          );
        }, shot.delay);
      });
    };

    // Rosy heart-themed sparkle burst when liking a photo
    triggerLikeSparkles = function (x, y) {
      const rosePalette = ["#fb7185", "#f43f5e", "#fda4af", "#fde68a", "#fff1f2"];
      rings.push({ x, y, r: 3, maxR: 36, alpha: 0.78, color: "#fb7185" });
      for (let i = 0; i < 20; i++) {
        const angle = (Math.PI * 2 * i) / 20 + (Math.random() - 0.5) * 0.25;
        const speed = 1.6 + Math.random() * 2.4;
        sparks.push({
          x,
          y,
          px: x,
          py: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.45,
          life: 1.0,
          decay: 0.02 + Math.random() * 0.012,
          size: 1.7 + Math.random() * 1.4,
          color: rosePalette[i % rosePalette.length],
          twinkle: Math.random() * Math.PI * 2,
        });
      }
      if (!fwRunning) {
        fwRunning = true;
        window.requestAnimationFrame(stepFireworks);
      }
    };

    document.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest(".photo-like-btn")) return;
      spawnFirework(e.clientX, e.clientY, false);
    });
  }

  /* ---- 5-Minute Active Stay Easter Egg Controller ---- */
  const easterEggEl = document.getElementById("easter-egg");
  const easterEggClose = document.getElementById("easter-egg-close");
  const easterEggDismiss = document.getElementById("easter-egg-dismiss");
  const easterEggReplay = document.getElementById("easter-egg-replay");

  if (easterEggEl) {
    const params = new URLSearchParams(window.location.search);
    const previewMode = params.get("easter") === "1" || params.get("easter") === "test";
    const STAY_TARGET_MS = previewMode ? 1200 : 5 * 60 * 1000;

    let elapsedActiveMs = 0;
    let activeSince = document.hidden ? null : performance.now();
    let easterTimerId = null;
    let easterTriggered = false;

    function openEasterEgg() {
      if (easterTriggered) return;
      easterTriggered = true;
      if (easterTimerId !== null) {
        window.clearTimeout(easterTimerId);
        easterTimerId = null;
      }
      easterEggEl.classList.add("is-open");
      easterEggEl.setAttribute("aria-hidden", "false");
      triggerCelebrationFireworks();
    }

    function closeEasterEgg() {
      easterEggEl.classList.remove("is-open");
      easterEggEl.setAttribute("aria-hidden", "true");
    }

    function scheduleEasterTimer() {
      if (easterTriggered || document.hidden) return;
      if (easterTimerId !== null) window.clearTimeout(easterTimerId);
      const remaining = Math.max(0, STAY_TARGET_MS - elapsedActiveMs);
      activeSince = performance.now();
      easterTimerId = window.setTimeout(openEasterEgg, remaining);
    }

    document.addEventListener("visibilitychange", () => {
      if (easterTriggered) return;
      if (document.hidden) {
        if (activeSince !== null) {
          elapsedActiveMs += performance.now() - activeSince;
          activeSince = null;
        }
        if (easterTimerId !== null) {
          window.clearTimeout(easterTimerId);
          easterTimerId = null;
        }
      } else {
        scheduleEasterTimer();
      }
    });

    if (easterEggClose) easterEggClose.addEventListener("click", closeEasterEgg);
    if (easterEggDismiss) easterEggDismiss.addEventListener("click", closeEasterEgg);
    if (easterEggReplay) {
      easterEggReplay.addEventListener("click", (e) => {
        e.stopPropagation();
        triggerCelebrationFireworks();
      });
    }
    easterEggEl.addEventListener("click", (e) => {
      if (e.target === easterEggEl) closeEasterEgg();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && easterEggEl.classList.contains("is-open")) {
        closeEasterEgg();
      }
    });

    scheduleEasterTimer();
  }
})();
