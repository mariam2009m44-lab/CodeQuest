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
  }

  function showInstallEntry() {
    if (isStandalone || document.getElementById("cqInstallEntry")) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "cqInstallEntry";
    btn.setAttribute("aria-label", "ثبّت تطبيق CodeQuest على جهازك");
    btn.innerHTML = '<i class="ri-rocket-2-line" aria-hidden="true"></i><span>ثبّت التطبيق</span>';
    btn.style.cssText = [
      "position:fixed", "inset-inline-end:14px", "bottom:14px", "z-index:2147483000",
      "display:inline-flex", "align-items:center", "gap:8px",
      "padding:11px 18px", "border:none", "border-radius:999px", "cursor:pointer",
      "font-family:Cairo,system-ui,sans-serif", "font-size:13px", "font-weight:800",
      "color:#fff", "background:linear-gradient(135deg,#5b55cf,#8a5cf6)",
      "box-shadow:0 10px 26px rgba(91,85,207,.45)", "direction:rtl"
    ].join(";");
    btn.addEventListener("click", onInstallClick);
    document.body.appendChild(btn);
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
