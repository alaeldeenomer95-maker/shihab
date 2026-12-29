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

  function scrollToLessons() {
    document.getElementById("lessons").scrollIntoView({ behavior: "smooth", block: "start" });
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
      scrollToLessons();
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

  buildLessonCards();
  setupFilters();
  setupDock();
  revealOnScroll();

  /* بطاقات الحصص داخل لوحة الاختبارات والحصص */
  function buildLessonCards() {
    const grid = document.getElementById("lib-grid");
    if (!grid) return;
    lessons.forEach(function (lesson) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "lib-card lib-lesson";
      card.dataset.cat = "lessons";
      card.dataset.id = lesson.id;
      card.innerHTML =
        '<span class="lib-badge badge-lesson" aria-hidden="true"><img alt="" loading="lazy"><span class="play-dot"></span></span>' +
        '<span class="lib-tag">حصة مسجّلة</span>' +
        '<strong class="lib-title"></strong>' +
        '<span class="lib-sub"></span>' +
        '<span class="lib-go">شاهد الحصة ▶</span>';
      card.querySelector("img").src = thumb(lesson.id);
      card.querySelector(".lib-title").textContent = lesson.title;
      card.querySelector(".lib-sub").innerHTML = "<bdi dir=\"ltr\"></bdi>";
      card.querySelector(".lib-sub bdi").textContent = lesson.duration + " — " + lesson.year;
      card.setAttribute("aria-label", "شاهد حصة " + lesson.title);
      card.addEventListener("click", function () {
        select(lesson);
        scrollToLessons();
      });
      grid.appendChild(card);
    });
  }

  /* تصفية البطاقات */
  function setupFilters() {
    const chips = Array.prototype.slice.call(document.querySelectorAll(".chip[data-filter]"));
    const cards = Array.prototype.slice.call(document.querySelectorAll("#lib-grid .lib-card"));
    const empty = document.getElementById("lib-empty");
    const count = document.getElementById("lib-count");
    if (!chips.length) return;

    function apply(filter) {
      let shown = 0;
      cards.forEach(function (card) {
        const ok = filter === "all" || card.dataset.cat === filter;
        card.hidden = !ok;
        if (ok) shown += 1;
      });
      chips.forEach(function (chip) {
        const on = chip.dataset.filter === filter;
        chip.classList.toggle("is-active", on);
        chip.setAttribute("aria-pressed", on ? "true" : "false");
      });
      if (empty) empty.hidden = shown !== 0;
      if (count) count.textContent = shown + (shown === 1 ? " عنصر" : shown === 2 ? " عنصران" : shown <= 10 ? " عناصر" : " عنصراً");
    }

    chips.forEach(function (chip) {
      chip.addEventListener("click", function () { apply(chip.dataset.filter); });
    });
    apply("all");
  }

  /* تمييز التبويب النشط في الشريط السفلي */
  function setupDock() {
    const links = Array.prototype.slice.call(document.querySelectorAll(".dock a[data-nav]"));
    if (!links.length) return;
    const map = {
      hero: ["hero"],
      library: ["library", "exams"],
      lessons: ["lessons"],
      contact: ["contact"]
    };
    function setActive(key) {
      links.forEach(function (a) {
        const on = a.dataset.nav === key;
        a.classList.toggle("is-active", on);
        if (on) a.setAttribute("aria-current", "true");
        else a.removeAttribute("aria-current");
      });
    }
    function update() {
      const y = window.scrollY + window.innerHeight * 0.35;
      let key = "hero";
      const order = [
        ["hero", "hero"],
        ["library", "library"],
        ["exams", "library"],
        ["lessons", "lessons"],
        ["about", "lessons"],
        ["path", "lessons"],
        ["schools", "lessons"],
        ["certificates", "lessons"],
        ["contact", "contact"]
      ];
      order.forEach(function (pair) {
        const el = document.getElementById(pair[0]);
        if (el && el.offsetTop <= y) key = pair[1];
      });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) key = "contact";
      setActive(key);
    }
    let ticking = false;
    window.addEventListener("scroll", function () {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () { update(); ticking = false; });
    }, { passive: true });
    links.forEach(function (a) {
      a.addEventListener("click", function () { setActive(a.dataset.nav); });
    });
    update();
  }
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
