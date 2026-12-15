/* CodeQuest PWA: service worker registration + in-site install experience.
   - Android/desktop Chrome/Edge: native install prompt behind a Cody-style button.
   - iPhone/iPad: no prompt exists, so show a short Arabic add-to-Home-Screen guide.
   - Already installed (standalone): nothing is shown. */
(function () {
  "use strict";

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {});
    });
  }

  var deferredPrompt = null;
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var isStandalone = window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    deferredPrompt = event;
    showInstallEntry();
  });

  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    removeEntry();
  });

  function removeEntry() {
    var entry = document.getElementById("cqInstallEntry");
    if (entry) entry.remove();
    releaseSpace();
  }

  // The entry never covers the page: it sits above any fixed bottom bar (measured, not guessed), can be dismissed for 14 days,
  // and stays out of the way of lesson and editor pages where the learner is working.
  var DISMISS_KEY = "cq_install_dismissed";
  function dismissed() {
    try { var t = Number(localStorage.getItem(DISMISS_KEY) || 0); return t && Date.now() - t < 14 * 864e5; } catch (e) { return false; }
  }
  function bottomBarHeight() {
    var h = 0;
    try {
      var all = document.body ? document.body.querySelectorAll("*") : [];
      for (var k = 0; k < all.length && k < 4000; k++) {
        var el = all[k];
        if (el.id === "cqInstallEntry" || el.closest("#cqInstallEntry")) continue;
        var cs = getComputedStyle(el);
        if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden") continue;
        var r = el.getBoundingClientRect();
        if (r.width < innerWidth * 0.5 || r.height < 30 || r.height > 160) continue;
        if (Math.abs(innerHeight - r.bottom) <= 28 && r.top > innerHeight * 0.5) h = Math.max(h, r.height + (innerHeight - r.bottom));
      }
    } catch (e) {}
    return h;
  }
  function placeEntry() {
    var entry = document.getElementById("cqInstallEntry");
    if (!entry) return;
    entry.style.bottom = (Math.round(bottomBarHeight()) + 14) + "px";
  }
  // Entry point only where it belongs: the home page and the academy hub.
  var INSTALL_PAGES = ["/", "/index.html", "/academy-hub.html"];
  function onInstallPage() {
    var path = location.pathname.replace(/\/index\.html$/, "/");
    return INSTALL_PAGES.indexOf(path) !== -1;
  }
  var savedBodyPadding = null;
  function reserveSpace(entry) {
    if (savedBodyPadding === null) savedBodyPadding = document.body.style.paddingBottom || "";
    var h = entry.getBoundingClientRect().height || 44;
    document.body.style.paddingBottom = Math.round(h + 26) + "px";
  }
  function releaseSpace() {
    if (savedBodyPadding === null) return;
    document.body.style.paddingBottom = savedBodyPadding;
    savedBodyPadding = null;
  }
  function showInstallEntry() {
    if (isStandalone || dismissed() || document.getElementById("cqInstallEntry")) return;
    if (!onInstallPage()) return;
    var box = document.createElement("div");
    box.id = "cqInstallEntry";
    // On a phone the entry is a small round button in the bottom corner, so it never sits on top of text.
    var compact = innerWidth <= 600;
    box.style.cssText = compact
      ? "position:fixed;left:12px;right:auto;bottom:14px;z-index:900;display:inline-flex;align-items:center;gap:6px;direction:rtl;"
      : "position:fixed;right:14px;bottom:14px;z-index:900;display:inline-flex;align-items:center;gap:6px;direction:rtl;max-width:calc(100vw - 28px)";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("aria-label", "ثبّت تطبيق CodeQuest على جهازك");
    btn.title = "ثبّت تطبيق CodeQuest على جهازك";
    // The label stays on phones: it is the only thing that always renders, whatever the icon font does.
    btn.innerHTML = '<i class="ri-rocket-2-line" aria-hidden="true"></i><span>ثبّت التطبيق</span>';
    btn.style.cssText = [
      "display:inline-flex", "align-items:center", "gap:6px",
      compact ? "padding:7px 12px" : "padding:9px 14px",
      compact ? "min-height:36px" : "",
      compact ? "font-size:12px" : "font-size:13px",
      "border:none", "border-radius:999px", "cursor:pointer",
      "font-family:Cairo,system-ui,sans-serif", "font-weight:800",
      "color:#fff", "background:linear-gradient(135deg,#5b55cf,#8a5cf6)",
      "box-shadow:0 8px 20px rgba(91,85,207,.4)"
    ].filter(Boolean).join(";");
    btn.addEventListener("click", onInstallClick);
    var x = document.createElement("button");
    x.type = "button";
    x.setAttribute("aria-label", "إخفاء زر التثبيت");
    x.textContent = "×";
    x.style.cssText = "width:" + (compact ? 24 : 28) + "px;height:" + (compact ? 24 : 28) + "px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(18,26,58,.9);color:#fff;font-size:15px;line-height:1;cursor:pointer";
    x.addEventListener("click", function () { try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {} removeEntry(); });
    box.appendChild(btn); box.appendChild(x);
    document.body.appendChild(box);
    reserveSpace(box);
    placeEntry();
    setTimeout(placeEntry, 600); setTimeout(placeEntry, 2000);
    window.addEventListener("resize", placeEntry);
  }

  async function onInstallClick() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      try { await deferredPrompt.userChoice; } catch (e) {}
      deferredPrompt = null;
      removeEntry();
      return;
    }
    if (isIOS) showIOSGuide();
  }

  function showIOSGuide() {
    if (document.getElementById("cqIOSGuide")) return;
    var wrap = document.createElement("div");
    wrap.id = "cqIOSGuide";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-label", "طريقة تثبيت التطبيق على آيفون");
    wrap.style.cssText = "position:fixed;inset:0;z-index:2147483001;display:grid;place-items:center;background:rgba(4,7,18,.6);padding:18px";
    wrap.innerHTML =
      '<div style="max-width:340px;width:100%;background:var(--surface,#121a3a);color:var(--text,#f3f4ff);border:1px solid var(--border,#30395a);border-radius:18px;padding:22px;font-family:Cairo,system-ui,sans-serif;direction:rtl">' +
      '<strong style="display:block;font-size:16px;margin-bottom:12px">ثبّت CodeQuest على جهازك</strong>' +
      '<ol style="margin:0 0 14px;padding-inline-start:20px;font-size:13px;line-height:2">' +
      '<li>اضغط زر المشاركة <span style="unicode-bidi:embed">(مربع وسهم لفوق)</span> في متصفح سفاري.</li>' +
      '<li>اختار «إضافة إلى الشاشة الرئيسية».</li>' +
      '<li>اضغط «إضافة»، وهتلاقي التطبيق على شاشتك زي أي تطبيق.</li>' +
      '</ol>' +
      '<button type="button" id="cqIOSGuideClose" style="width:100%;padding:11px;border:none;border-radius:12px;background:linear-gradient(135deg,#5b55cf,#8a5cf6);color:#fff;font-family:inherit;font-weight:800;font-size:13px;cursor:pointer">تمام، فهمت</button>' +
      '</div>';
    wrap.addEventListener("click", function (e) { if (e.target === wrap) wrap.remove(); });
    document.body.appendChild(wrap);
    document.getElementById("cqIOSGuideClose").addEventListener("click", function () { wrap.remove(); });
  }

  window.addEventListener("load", function () {
    // iOS never fires beforeinstallprompt: offer the entry point directly.
    if (isIOS && !isStandalone) showInstallEntry();
  });
})();
// Learner activity: one small event per page open (fire and forget, never blocks).
import("./activity-log.js").catch(() => {});
