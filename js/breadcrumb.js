/* Shared page trail: الرئيسية › ... › current page. One include per page. */
(function () {
  "use strict";
  if (document.querySelector(".cq-breadcrumb")) return;

  var PARENTS = {
    "languages.html": null,
    "course-path.html": ["languages.html", "المسارات"],
    "levels.html": null,
    "lecture.html": ["levels.html", "المستويات"],
    "python-chapters.html": ["languages.html", "المسارات"],
    "python-lesson.html": ["python-chapters.html", "فصول Python"],
    "java-chapters.html": ["languages.html", "المسارات"],
    "java-lessons.html": ["java-chapters.html", "فصول Java"],
    "games.html": null,
    "game-quiz.html": ["games.html", "الألعاب"],
    "game-memory.html": ["games.html", "الألعاب"],
    "game-image-puzzle.html": ["games.html", "الألعاب"],
    "game-build.html": ["games.html", "الألعاب"],
    "game-bug.html": ["games.html", "الألعاب"],
    "game-match.html": ["games.html", "الألعاب"],
    "game-speed.html": ["games.html", "الألعاب"],
    "playground.html": null,
    "projects.html": null,
    "achievements.html": null,
    "progress.html": null,
    "profile.html": null,
    "settings.html": null,
    "avatar.html": ["profile.html", "الملف الشخصي"],
    "parent.html": null,
    "placement.html": null
  };

  var page = location.pathname.split("/").pop() || "index.html";
  if (!(page in PARENTS)) return;

  var current = (document.title.split("|")[0] || "").trim() || "الصفحة";
  if (page === "course-path.html") {
    var lang = new URLSearchParams(location.search).get("lang");
    var names = { python: "Python", javascript: "JavaScript", cpp: "C++", java: "Java" };
    if (names[lang]) current = "مسار " + names[lang];
  }

  var crumbs = [["dashboard.html", "الرئيسية"]];
  var parent = PARENTS[page];
  if (parent) crumbs.push(parent);
  crumbs.push([null, current]);

  var style = document.createElement("style");
  style.textContent =
    ".cq-breadcrumb{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;overflow-x:auto;" +
    "padding:8px 14px;margin:10px auto 0;max-width:1100px;width:calc(100% - 24px);box-sizing:border-box;" +
    "font-family:'Cairo',sans-serif;font-size:.82rem;font-weight:700;line-height:1.6;" +
    "color:var(--muted,#5b6b8c);scrollbar-width:none}" +
    ".cq-breadcrumb::-webkit-scrollbar{display:none}" +
    ".cq-breadcrumb a{color:var(--cyan,#0e9bb5);text-decoration:none;white-space:nowrap}" +
    ".cq-breadcrumb a:hover{text-decoration:underline}" +
    ".cq-breadcrumb a:focus-visible{outline:3px solid var(--cyan,#0e9bb5);outline-offset:2px;border-radius:6px}" +
    ".cq-breadcrumb .cq-bc-sep{opacity:.55;white-space:nowrap}" +
    ".cq-breadcrumb .cq-bc-home{font-size:.95rem}" +
    ".cq-breadcrumb [aria-current]{color:inherit;opacity:.9;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}";
  document.head.appendChild(style);

  var nav = document.createElement("nav");
  nav.className = "cq-breadcrumb";
  nav.setAttribute("aria-label", "مسار الصفحة");
  crumbs.forEach(function (c, i) {
    if (i > 0) {
      var sep = document.createElement("span");
      sep.className = "cq-bc-sep";
      sep.setAttribute("aria-hidden", "true");
      sep.textContent = "‹";
      nav.appendChild(sep);
    }
    if (c[0]) {
      var a = document.createElement("a");
      a.href = c[0];
      a.textContent = c[1];
      if (i === 0) { a.className = "cq-bc-home"; a.setAttribute("aria-label", "العودة للصفحة الرئيسية"); }
      nav.appendChild(a);
    } else {
      var span = document.createElement("span");
      span.setAttribute("aria-current", "page");
      span.textContent = c[1];
      nav.appendChild(span);
    }
  });

  function mount() {
    var header = document.querySelector("header");
    if (header && header.parentNode) { header.parentNode.insertBefore(nav, header.nextSibling); return; }
    var main = document.querySelector("main");
    if (main && main.parentNode) { main.parentNode.insertBefore(nav, main); return; }
    document.body.insertBefore(nav, document.body.firstChild);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
