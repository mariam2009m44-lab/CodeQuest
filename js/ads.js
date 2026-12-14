/* CodeQuest ad slots.
 *
 * Reads window.CODEQUEST_ADS (js/ads-config.js). The AdSense site code itself
 * sits in the <head> of the eleven public content pages, so this file only
 * fills the in-page slots with the unit ids from the config and asks AdSense
 * for them. While the switch is off it does nothing at all: no markup, no
 * request.
 */
(function () {
  "use strict";

  var cfg = window.CODEQUEST_ADS;
  if (!cfg || cfg.enabled !== true || !cfg.client) return;

  var slots = document.querySelectorAll(".cq-ad-slot[data-cq-ad-slot]");
  var units = [];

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
    units.push(ins);
  });

  if (!units.length) return;

  // The site code is loaded by the page head. If a page somehow lacks it, do
  // nothing: the slots keep their reserved box and no request is made.
  var loader = document.querySelector('script[src*="adsbygoogle.js"]');
  if (!loader) return;

  var push = function () {
    Array.prototype.forEach.call(units, function () {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    });
  };

  if (Array.isArray(window.adsbygoogle)) push();
  else loader.addEventListener("load", push);
})();
