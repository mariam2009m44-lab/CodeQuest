/* CodeQuest ad slots.
 *
 * Reads window.CODEQUEST_ADS (js/ads-config.js). While the switch is off this
 * file does nothing at all: it adds no markup, loads no script and makes no
 * network request. The AdSense loader is created here and nowhere else.
 */
(function () {
  "use strict";

  var cfg = window.CODEQUEST_ADS;
  if (!cfg || cfg.enabled !== true || !cfg.client) return;

  var slots = document.querySelectorAll(".cq-ad-slot[data-cq-ad-slot]");
  var filled = 0;

  Array.prototype.forEach.call(slots, function (slot) {
    var unit = cfg.units && cfg.units[slot.getAttribute("data-cq-ad-slot")];
    if (!unit) return;

    var ins = document.createElement("ins");
    ins.className = "adsbygoogle";
    ins.setAttribute("data-ad-client", cfg.client);
    ins.setAttribute("data-ad-slot", String(unit));
    ins.setAttribute("data-ad-format", "auto");
    ins.setAttribute("data-full-width-responsive", "true");
    slot.appendChild(ins);
    slot.removeAttribute("aria-hidden");
    slot.setAttribute("data-state", "on");
    filled++;
  });

  if (!filled) return;

  var loader = document.createElement("script");
  loader.async = true;
  loader.src =
    "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" +
    encodeURIComponent(cfg.client);
  loader.crossOrigin = "anonymous";
  loader.onload = function () {
    Array.prototype.forEach.call(
      document.querySelectorAll(".cq-ad-slot[data-state='on'] .adsbygoogle"),
      function () {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      }
    );
  };
  document.head.appendChild(loader);
})();
