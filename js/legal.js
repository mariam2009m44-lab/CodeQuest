/* =========================================
   CodeQuest · صفحات السياسات: فهرس، تقدّم، وحركة
   ------------------------------------------------------------
   يعمل هذا الملف على صفحات privacy / terms / cookies / contact.

   قواعد ثابتة:
   - الصفحة تُقرأ كاملة من غير JavaScript. كل النص ظاهر
     في HTML، وهذا الملف يضيف الراحة فقط.
   - الحركة تُحترم فيها إعدادات المنصة (html[data-motion])
     وإعداد النظام (prefers-reduced-motion).
   - لا نُخفي أي قسم قبل التأكد من أن JavaScript يعمل،
     ولا نُخفيه إلا إذا كان أسفل الشاشة أصلًا.
========================================= */
(function () {
  "use strict";

  var root = document.documentElement;
  var reduceQuery = null;
  try {
    reduceQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  } catch (error) {
    reduceQuery = null;
  }

  function motionAllowed() {
    if (root.dataset.motion === "off") return false;
    if (reduceQuery && reduceQuery.matches) return false;
    return true;
  }

  function each(list, fn) {
    Array.prototype.forEach.call(list || [], fn);
  }

  var sections = [];
  var links = [];
  var progressBar = document.querySelector(".legal-progress__bar");
  var countLabel = document.querySelector("[data-toc-count]");
  var currentLabels = document.querySelectorAll("[data-toc-current]");
  var tocTrack = document.querySelector(".legal-toc__track");
  var topButton = document.querySelector(".legal-top");
  var mobileToc = document.querySelector(".legal-toc-mobile");
  var activeId = "";
  var ticking = false;

  function shortTitle(text) {
    return (text || "").replace(/^\s*\d+\s*[.٫]\s*/, "").trim();
  }

  function collect() {
    each(document.querySelectorAll(".legal-section[id]"), function (section) {
      sections.push({ el: section, id: section.id, title: shortTitle(section.querySelector("h2") ? section.querySelector("h2").textContent : "") });
    });
    each(document.querySelectorAll('.legal-toc a[href^="#"], .legal-toc-mobile a[href^="#"]'), function (link) {
      var id = link.getAttribute("href").slice(1);
      if (id) links.push({ el: link, id: id });
    });
  }

  /* ---------- ظهور الأقسام عند الوصول إليها ---------- */

  var pendingSections = [];

  function reveal(el) {
    el.classList.remove("is-pending");
    el.classList.add("is-in");
  }

  // ظهور فوري بلا حركة: للانتقال المباشر إلى قسم (رابط في الفهرس أو #hash).
  function revealInstant(el) {
    if (!el) return;
    el.style.transition = "none";
    reveal(el);
    pendingSections = pendingSections.filter(function (item) { return item !== el; });
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () { el.style.transition = ""; });
    });
  }

  function revealHashTarget() {
    if (!window.location.hash) return;
    var id = window.location.hash.slice(1);
    for (var i = 0; i < sections.length; i += 1) {
      if (sections[i].id === id) { revealInstant(sections[i].el); return; }
    }
  }

  function revealAll() {
    each(sections, function (item) { reveal(item.el); });
    pendingSections = [];
  }

  // شبكة أمان: أي قسم دخل الشاشة ولم يظهر بعد، نُظهره الآن.
  function rescueVisible() {
    if (!pendingSections.length) return;
    var height = window.innerHeight;
    pendingSections = pendingSections.filter(function (el) {
      if (el.getBoundingClientRect().top < height) {
        reveal(el);
        return false;
      }
      return true;
    });
  }

  function initReveal() {
    if (!motionAllowed() || !("IntersectionObserver" in window)) {
      revealAll();
      return;
    }

    each(sections, function (item) {
      // لا نُخفي إلا ما هو أسفل الشاشة الآن، حتى لا يظهر النص ثم يختفي.
      if (item.el.getBoundingClientRect().top > window.innerHeight * 0.9) {
        item.el.classList.add("is-pending");
        pendingSections.push(item.el);
      } else {
        item.el.classList.add("is-in");
      }
    });

    if (!pendingSections.length) return;

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          reveal(entry.target);
          pendingSections = pendingSections.filter(function (el) { return el !== entry.target; });
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px 10% 0px", threshold: 0.05 }
    );

    pendingSections.forEach(function (el) { observer.observe(el); });

    // لو تعطّل المراقب لأي سبب، الأقسام التي تدخل الشاشة تظهر على أي حال.
    window.setTimeout(rescueVisible, 1500);
    window.addEventListener("load", function () { window.setTimeout(rescueVisible, 500); }, { once: true });
    window.addEventListener("resize", rescueVisible, { passive: true });
    window.addEventListener("beforeprint", revealAll);

    if (reduceQuery && reduceQuery.addEventListener) {
      reduceQuery.addEventListener("change", function () {
        if (!motionAllowed()) revealAll();
      });
    }
    window.addEventListener("cq:motionchange", function () {
      if (!motionAllowed()) revealAll();
    });
  }

  /* ---------- القسم الحالي ---------- */

  function setActive(id) {
    if (!id || id === activeId) return;
    activeId = id;

    var index = -1;
    for (var i = 0; i < sections.length; i += 1) {
      if (sections[i].id === id) { index = i; break; }
    }
    if (index < 0) return;

    each(links, function (link) {
      if (link.id === id) {
        link.el.setAttribute("aria-current", "location");
      } else {
        link.el.removeAttribute("aria-current");
      }
    });

    if (countLabel) {
      countLabel.textContent = "القسم " + (index + 1) + " من " + sections.length;
    }
    each(currentLabels, function (label) {
      label.textContent = sections[index].title;
    });
    if (tocTrack) {
      var ratio = Math.max(0.04, sections.length > 1 ? index / (sections.length - 1) : 1);
      var fill = tocTrack.firstElementChild;
      if (fill) fill.style.transform = "scaleX(" + ratio.toFixed(3) + ")";
    }
  }

  function updateActive() {
    if (!sections.length) return;

    var line = window.innerHeight * 0.24;
    var current = sections[0].id;

    for (var i = 0; i < sections.length; i += 1) {
      if (sections[i].el.getBoundingClientRect().top <= line) {
        current = sections[i].id;
      } else {
        break;
      }
    }

    // في آخر الصفحة نُثبّت القسم الأخير.
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      current = sections[sections.length - 1].id;
    }

    setActive(current);
  }

  /* ---------- شريط التقدّم وزر الأعلى ---------- */

  function updateProgress() {
    if (progressBar) {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 1;
      progressBar.style.transform = "scaleX(" + ratio.toFixed(4) + ")";
    }

    if (topButton) {
      var show = window.scrollY > 720;
      if (show) {
        if (topButton.hidden) {
          topButton.hidden = false;
          // إطار واحد قبل إضافة الكلاس حتى تعمل الحركة.
          window.requestAnimationFrame(function () { topButton.classList.add("is-shown"); });
        }
      } else if (!topButton.hidden) {
        topButton.classList.remove("is-shown");
        window.setTimeout(function () {
          if (window.scrollY <= 720) topButton.hidden = true;
        }, 200);
      }
    }
  }

  var lastRescue = 0;

  function onScroll() {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(function () {
      ticking = false;
      updateProgress();
      updateActive();
      var now = Date.now();
      if (pendingSections.length && now - lastRescue > 250) {
        lastRescue = now;
        rescueVisible();
      }
    });
  }

  /* ---------- الفهرس المطوي على الهاتف ---------- */

  function initMobileToc() {
    if (!mobileToc) return;
    mobileToc.addEventListener("click", function (event) {
      var link = event.target.closest ? event.target.closest("a") : null;
      if (link) mobileToc.removeAttribute("open");
    });
    // على الحاسوب لا داعي لبقائه مفتوحًا.
    var wide = window.matchMedia("(min-width: 1000px)");
    function sync() {
      if (wide.matches) mobileToc.removeAttribute("open");
    }
    if (wide.addEventListener) wide.addEventListener("change", sync);
    sync();
  }

  /* ---------- التشغيل ---------- */

  function init() {
    collect();
    if (!sections.length) return;

    try { initReveal(); } catch (error) { revealAll(); }
    try { initMobileToc(); } catch (error) { /* الفهرس نفسه يعمل من غير هذا السطر */ }

    if (topButton) {
      topButton.addEventListener("click", function () {
        var smooth = motionAllowed();
        try {
          window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
        } catch (error) {
          window.scrollTo(0, 0);
        }
        var heading = document.querySelector(".legal-hero h1");
        if (heading) {
          heading.setAttribute("tabindex", "-1");
          heading.focus({ preventScroll: true });
        }
      });
    }

    revealHashTarget();

    updateProgress();
    updateActive();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("hashchange", function () {
      revealHashTarget();
      window.setTimeout(updateActive, 60);
    });

    // الانتقال من الفهرس: القسم المقصود يظهر فورًا، بلا انتظار الحركة.
    document.addEventListener("click", function (event) {
      var link = event.target.closest ? event.target.closest('a[href^="#"]') : null;
      if (!link) return;
      var id = link.getAttribute("href").slice(1);
      for (var i = 0; i < sections.length; i += 1) {
        if (sections[i].id === id) { revealInstant(sections[i].el); return; }
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
})();
