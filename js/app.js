(function () {
  const lessons = Array.isArray(window.LESSONS) ? window.LESSONS : [];
  const playlist = document.getElementById("playlist");
  const poster = document.getElementById("poster");
  const posterImg = document.getElementById("poster-img");
  const frame = document.getElementById("frame");
  const npTitle = document.getElementById("np-title");
  const npMeta = document.getElementById("np-meta");
  const npSource = document.getElementById("np-source");
  const npLink = document.getElementById("np-link");

  let current = lessons[0] || null;
  let started = false;

  function thumb(id) {
    return "https://i.ytimg.com/vi/" + id + "/hqdefault.jpg";
  }

  function watchUrl(id) {
    return "https://www.youtube.com/watch?v=" + encodeURIComponent(id);
  }

  function embedUrl(id) {
    return "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) + "?autoplay=1&rel=0";
  }

  function renderMeta(lesson) {
    npTitle.textContent = lesson.title;
    npMeta.textContent = lesson.subtitle + " — " + lesson.duration;
    npSource.textContent = lesson.source;
    npLink.href = watchUrl(lesson.id);
    posterImg.src = thumb(lesson.id);
    posterImg.alt = "صورة مصغّرة لحصة " + lesson.title;
  }

  function markCurrent(id) {
    playlist.querySelectorAll(".lesson").forEach(function (btn) {
      btn.setAttribute("aria-current", btn.dataset.id === id ? "true" : "false");
    });
  }

  function play(lesson) {
    current = lesson;
    renderMeta(lesson);
    markCurrent(lesson.id);
    started = true;
    poster.hidden = true;
    frame.hidden = false;
    frame.src = embedUrl(lesson.id);
    frame.title = "مشاهدة: " + lesson.title;
  }

  function select(lesson) {
    current = lesson;
    renderMeta(lesson);
    markCurrent(lesson.id);
    if (started) {
      frame.src = embedUrl(lesson.id);
      frame.title = "مشاهدة: " + lesson.title;
    }
  }

  lessons.forEach(function (lesson, index) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "lesson";
    btn.dataset.id = lesson.id;
    btn.setAttribute("role", "listitem");
    btn.setAttribute("aria-current", index === 0 ? "true" : "false");
    btn.innerHTML =
      '<span class="lesson-thumb"><img src="' + thumb(lesson.id) + '" alt=""><span class="lesson-play" aria-hidden="true"></span></span>' +
      "<span><strong></strong><span class=\"lesson-source\"></span><span class=\"lesson-time\"></span></span>";
    btn.querySelector("strong").textContent = lesson.title;
    btn.querySelector(".lesson-source").textContent = lesson.source;
    btn.querySelector(".lesson-time").textContent = lesson.duration + " — " + lesson.year;
    btn.addEventListener("click", function () {
      select(lesson);
      document.getElementById("lessons").scrollIntoView({ behavior: "smooth", block: "start" });
    });
    playlist.appendChild(btn);
  });

  if (current) renderMeta(current);

  poster.addEventListener("click", function () {
    if (current) play(current);
  });

  const lightbox = document.getElementById("lightbox");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxTitle = document.getElementById("lightbox-title");
  document.querySelectorAll(".cert-card").forEach(function (card) {
    card.addEventListener("click", function () {
      lightboxImg.src = card.dataset.cert;
      lightboxImg.alt = card.dataset.title;
      lightboxTitle.textContent = card.dataset.title;
      if (typeof lightbox.showModal === "function") lightbox.showModal();
    });
  });

  revealOnScroll();
  drawBoard();
})();

function revealOnScroll() {
  const nodes = document.querySelectorAll(".reveal");
  if (!nodes.length) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) {
    nodes.forEach(function (node) { node.classList.add("in"); });
    return;
  }
  const observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("in");
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.01, rootMargin: "0px 0px 18% 0px" });
  nodes.forEach(function (node) { observer.observe(node); });
}

function drawBoard() {
  const canvas = document.getElementById("board");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const symbols = ["π", "∑", "∫", "√", "Δ", "θ", "∞", "λ", "ƒ", "∂"];
  let width = 0;
  let height = 0;
  let t = 0;
  let raf = 0;

  function resize() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function frame() {
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = "rgba(198, 161, 90, 0.07)";
    ctx.lineWidth = 1;
    const gap = 32;
    for (let x = 0; x < width; x += gap) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += gap) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    const cx = width * 0.22;
    const cy = height * 0.34;
    const radius = Math.min(width, height) * 0.18;
    ctx.strokeStyle = "rgba(231, 211, 161, 0.28)";
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + (reduce ? Math.PI * 1.4 : (t * 0.012) % (Math.PI * 2)));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    const ang = reduce ? 0.8 : t * 0.012;
    ctx.lineTo(cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius);
    ctx.stroke();

    ctx.strokeStyle = "rgba(125, 156, 214, 0.32)";
    ctx.beginPath();
    for (let x = 0; x <= width; x += 6) {
      const y = height * 0.82 + Math.sin(x * 0.018 + (reduce ? 0 : t * 0.02)) * 14;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = "rgba(244, 240, 230, 0.16)";
    ctx.font = "22px Georgia, serif";
    symbols.forEach(function (symbol, i) {
      const x = ((i * 97) % Math.max(width - 30, 1)) + 8;
      const y = 40 + ((i * 73) % Math.max(height - 80, 1)) + (reduce ? 0 : Math.sin(t * 0.01 + i) * 8);
      ctx.fillText(symbol, x, y);
    });

    if (!reduce) {
      t += 1;
      raf = requestAnimationFrame(frame);
    }
  }

  resize();
  frame();
  window.addEventListener("resize", function () {
    resize();
    if (reduce) frame();
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) cancelAnimationFrame(raf);
    else if (!reduce) frame();
  });
}
