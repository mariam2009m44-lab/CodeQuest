/* CodeQuest — motion layer
   Brings the existing pages to life: entrance and scroll reveals, a breathing
   Cody who reacts to the cursor and to taps, ambient dust in the hero, and a
   sticky header that settles on scroll. It never changes layout or text and it
   stays off entirely when the device asks for reduced motion. */
(function () {
  "use strict";

  var root = document.documentElement;
  var reduce = false;
  try {
    reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch (e) {}
  if (reduce) return;

  root.classList.add("cq-motion");
  // Her admin space stays calm: gentle fades only, no hover lifts or dust.
  try {
    if (/admin/i.test(location.pathname)) root.classList.add("cq-quiet");
  } catch (e) {}

  var REVEAL_SELECTOR = [
    "main h2", "main .section-heading", "main .page-title",
    ".card", ".game-card", ".lang-card", ".hub-card", ".academy-card",
    ".profile-stat-card", ".stat-card", ".unit-card", ".activity-card",
    ".store-card", ".article-card", ".project-card", ".wallet-card",
    ".cq-live-academy__feature", ".cq-access-card", ".cq-cody-intro__visual",
    ".cq-start-here__inner", ".legal-section", ".legal-card", ".panel",
    ".course-progress", ".badge-card", ".gem-chip", ".vault",
    "main section > .container > p", "main section > .container > .lead",
    ".cq-live-academy__intro", ".cq-cody-intro__inner", ".cq-access-doors__heading",
    ".about p"
  ].join(",");

  function isRendered(el) {
    if (!el.getClientRects().length) return false;
    if (el.closest("header, footer, nav, .nav-links")) return false;
    var cs = window.getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden") return false;
    if (cs.position === "fixed" || cs.position === "sticky") return false;
    if (cs.animationName && cs.animationName !== "none") return false;
    if (cs.transform && cs.transform !== "none" && cs.transform !== "matrix(1, 0, 0, 1, 0, 0)") return false;
    if (el.closest(".hero")) return false;
    var r = el.getBoundingClientRect();
    if (r.height < 8) return false;
    return true;
  }

  var pending = [];

  function collect() {
    var nodes = document.querySelectorAll(REVEAL_SELECTOR);
    var picked = [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.classList.contains("cq-r")) continue;
      if (!isRendered(el)) continue;
      picked.push(el);
    }
    // Drop any element that contains another picked element: the innermost
    // block animates, so nothing fades twice.
    var keep = picked.filter(function (el) {
      for (var j = 0; j < picked.length; j++) {
        if (picked[j] !== el && el.contains(picked[j])) return false;
      }
      return true;
    });
    keep.forEach(function (el) {
      el.classList.add("cq-r");
      var group = el.parentElement;
      var idx = group ? Array.prototype.indexOf.call(group.children, el) : 0;
      var delay = Math.min(idx, 6) * 65;
      el.style.setProperty("--cq-d", delay + "ms");
      pending.push(el);
    });
  }

  function reveal(el) {
    el.classList.add("cq-r-in");
    var idx = pending.indexOf(el);
    if (idx > -1) pending.splice(idx, 1);
    var delay = parseFloat(el.style.getPropertyValue("--cq-d")) || 0;
    window.setTimeout(function () {
      el.classList.add("cq-r-done");
      el.style.willChange = "";
    }, delay + 620);
  }

  function watch() {
    if (!("IntersectionObserver" in window)) {
      pending.slice().forEach(reveal);
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          reveal(entry.target);
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: "0px 0px 14% 0px", threshold: 0 });
    pending.slice().forEach(function (el) { io.observe(el); });

    // Safety sweep: if anything is on screen but was missed (late layout,
    // a tab that was hidden), reveal it on the next scroll or resize.
    var ticking = false;
    function sweep() {
      ticking = false;
      if (!pending.length) {
        window.removeEventListener("scroll", queue, { passive: true });
        window.removeEventListener("resize", queue);
        return;
      }
      var vh = window.innerHeight || 800;
      pending.slice().forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < vh * 0.96 && r.bottom > 0) reveal(el);
      });
    }
    function queue() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(sweep);
    }
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    document.addEventListener("click", queue, true);
    document.addEventListener("keydown", queue, true);
    document.addEventListener("visibilitychange", queue);
    window.setTimeout(sweep, 600);
    // Belt and braces: anything that becomes visible without a scroll or a
    // click (a tab opening, data landing late) still gets revealed.
    var poll = window.setInterval(function () {
      if (!pending.length) { window.clearInterval(poll); return; }
      queue();
    }, 1200);
  }

  /* ---- Cody comes alive ---- */
  var CODY_SELECTOR = [
    "img.cody-hero-image", ".cq-cody-intro__mascot", ".cq-live-academy__cody",
    "video#startHereVideo",
    ".cody-character", "img[src*='cody']", "img[alt*='كودي']", "img[alt*='Cody']"
  ].join(",");

  function react(el, cls, ms) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    window.setTimeout(function () { el.classList.remove(cls); }, ms);
  }

  /* A still PNG cannot lift a hand, so a greeting is a wave-like sway followed by
     a laugh: wide enough to read at a glance, always back to rest. */
  function greetCody(art) {
    if (!art || art.tagName === "VIDEO" || !art.isConnected) return;
    art.classList.remove("cq-cody-happy", "cq-cody-wave");
    void art.offsetWidth;
    art.classList.add("cq-cody-wave");
    window.setTimeout(function () {
      if (!art.isConnected) return;
      art.classList.remove("cq-cody-wave");
      void art.offsetWidth;
      art.classList.add("cq-cody-happy");
      window.setTimeout(function () { art.classList.remove("cq-cody-happy"); }, 980);
    }, 1440);
  }

  function sparkleAt(host, count) {
    if (!host || !host.isConnected) return;
    var box = host.getBoundingClientRect();
    if (!box.width) return;
    var wrap = host.closest(".cq-cody-stage, .cq-cody-intro__visual, .character-area");
    if (!wrap) {
      wrap = host.parentElement;
      if (!wrap) return;
      if (window.getComputedStyle(wrap).position === "static") wrap.style.position = "relative";
    }
    var wbox = wrap.getBoundingClientRect();
    var cx = box.left - wbox.left + box.width / 2;
    var cy = box.top - wbox.top + box.height / 2;
    for (var i = 0; i < count; i++) {
      var s = document.createElement("span");
      var angle = (Math.PI * 2 * i) / count + Math.random() * 0.6;
      var dist = 26 + Math.random() * 30;
      s.className = "cq-spark";
      s.setAttribute("aria-hidden", "true");
      s.style.left = cx + "px";
      s.style.top = cy + "px";
      s.style.setProperty("--sx", Math.cos(angle) * dist + "px");
      s.style.setProperty("--sy", Math.sin(angle) * dist + "px");
      wrap.appendChild(s);
      (function (node) {
        window.setTimeout(function () { node.remove(); }, 780);
      })(s);
    }
  }

  function bringCodyToLife() {
    var codies = document.querySelectorAll(CODY_SELECTOR);
    var seen = 0;
    Array.prototype.forEach.call(codies, function (el) {
      // The live-academy tile drives its own Cody from CSS (mouth, head, bob),
      // so the generic float never moves him out of the 54px frame.
      if (el.closest(".cq-live-academy__cody")) return;
      var cs = window.getComputedStyle(el);
      if (cs.animationName && cs.animationName !== "none") return;
      if (!el.getClientRects().length) return;
      el.classList.add("cq-cody-alive");
      // Staggered durations and offsets: the Codys on one page never breathe
      // and hop in unison.
      el.style.setProperty("--cq-bob", (6.2 + (seen % 4) * 0.9).toFixed(1) + "s");
      el.style.setProperty("--cq-glow", (7 + (seen % 3) * 0.8).toFixed(1) + "s");
      el.style.setProperty("--cq-delay", (-(seen * 1.7)).toFixed(1) + "s");
      seen++;
    });

    // The CSS-drawn Cody in the LIVE LEARNING SPACE tile talks, blinks and laughs
    // when tapped; he also waves once when the card first comes into view.
    var tile = document.querySelector(".cq-live-academy__cody");
    if (tile) {
      var tileCody = tile.querySelector(".cody-character");
      if (tileCody) {
        tile.addEventListener("click", function () {
          react(tileCody, "is-waving", 1300);
          react(tileCody, "is-happy", 1900);
        });
        if ("IntersectionObserver" in window) {
          var tileWatch = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
              if (!entry.isIntersecting) return;
              tileWatch.disconnect();
              window.setTimeout(function () { react(tileCody, "is-waving", 1300); }, 480);
            });
          }, { threshold: 0.7 });
          tileWatch.observe(tile);
        }
      }
    }

    // Every other Cody answers its own tap: a wave, a laugh and a puff of sparks.
    Array.prototype.forEach.call(document.querySelectorAll(".cq-cody-alive"), function (art) {
      if (art.tagName === "VIDEO") return;
      if (art.closest(".character-area")) return; // the hero stage has its own tap
      var host = art.closest(".cq-cody-intro__visual") || art.parentElement || art;
      host.addEventListener("click", function () {
        greetCody(art);
        sparkleAt(art, 6);
      });
      host.style.cursor = "pointer";
    });

    // Each PNG Cody greets on his own the first time he is on screen, staggered
    // so a page with more than one never waves in unison.
    if ("IntersectionObserver" in window) {
      var greeted = 0;
      var greetWatch = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          greetWatch.unobserve(entry.target);
          var art = entry.target;
          var delay = 420 + greeted * 520;
          greeted += 1;
          window.setTimeout(function () { greetCody(art); }, delay);
        });
      }, { threshold: 0.6 });
      Array.prototype.forEach.call(document.querySelectorAll(".cq-cody-alive"), function (art) {
        if (art.tagName === "VIDEO") return;
        if (art.closest(".cq-live-academy__cody")) return;
        greetWatch.observe(art);
      });
    }

    var stage = document.querySelector(".character-area");
    if (!stage) return;

    // Cursor parallax: Cody leans a couple of pixels toward the pointer.
    var fine = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
    if (fine && window.innerWidth > 900) {
      var raf = null;
      stage.addEventListener("pointermove", function (ev) {
        if (raf) return;
        raf = window.requestAnimationFrame(function () {
          raf = null;
          var r = stage.getBoundingClientRect();
          var dx = ((ev.clientX - r.left) / r.width - 0.5) * 2;
          var dy = ((ev.clientY - r.top) / r.height - 0.5) * 2;
          var art = stage.querySelector(".cq-cody-alive");
          if (art) art.style.translate = (dx * 7).toFixed(1) + "px " + (dy * 5).toFixed(1) + "px";
        });
      });
      stage.addEventListener("pointerleave", function () {
        var art = stage.querySelector(".cq-cody-alive");
        if (art) art.style.translate = "";
      });
    }

    // Tap or click Cody: a wave, a laugh and a puff of sparks.
    stage.addEventListener("click", function (ev) {
      var art = stage.querySelector(".cq-cody-alive");
      if (!art) return;
      greetCody(art);

      var box = stage.getBoundingClientRect();
      var cx = ev.clientX ? ev.clientX - box.left : box.width / 2;
      var cy = ev.clientY ? ev.clientY - box.top : box.height / 2;
      for (var i = 0; i < 6; i++) {
        var s = document.createElement("span");
        var angle = (Math.PI * 2 * i) / 6 + Math.random() * 0.5;
        var dist = 34 + Math.random() * 26;
        s.className = "cq-spark";
        s.setAttribute("aria-hidden", "true");
        s.style.left = cx + "px";
        s.style.top = cy + "px";
        s.style.setProperty("--sx", Math.cos(angle) * dist + "px");
        s.style.setProperty("--sy", Math.sin(angle) * dist + "px");
        stage.appendChild(s);
        (function (node) {
          window.setTimeout(function () { node.remove(); }, 780);
        })(s);
      }
    });

    // Ambient dust, desktop only so phones stay light.
    if (window.innerWidth > 760) {
      for (var d = 0; d < 5; d++) {
        var dust = document.createElement("span");
        dust.className = "cq-dust";
        dust.setAttribute("aria-hidden", "true");
        dust.style.left = 12 + Math.random() * 76 + "%";
        dust.style.top = 55 + Math.random() * 35 + "%";
        var size = 2 + Math.random() * 3;
        dust.style.width = size + "px";
        dust.style.height = size + "px";
        dust.style.setProperty("--dx", (Math.random() * 30 - 15).toFixed(0) + "px");
        dust.style.animationDuration = 9 + Math.random() * 7 + "s";
        dust.style.animationDelay = (Math.random() * 8).toFixed(1) + "s";
        dust.style.opacity = "0";
        stage.appendChild(dust);
      }
    }
  }

  /* ---- sticky header settles once you scroll ---- */
  function headerLife() {
    var header = document.querySelector("header.container, header.topbar, .topbar, header");
    if (!header) return;
    var last = -1;
    function check() {
      var y = window.scrollY || window.pageYOffset || 0;
      var on = y > 10 ? 1 : 0;
      if (on !== last) {
        last = on;
        header.classList.toggle("cq-scrolled", !!on);
      }
    }
    window.addEventListener("scroll", check, { passive: true });
    check();
  }

  function start() {
    try { collect(); } catch (e) {}
    try { watch(); } catch (e) {}
    try { bringCodyToLife(); } catch (e) {}
    try { headerLife(); } catch (e) {}
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
