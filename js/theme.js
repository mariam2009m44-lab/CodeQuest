(function () {
  "use strict";

  const THEME_KEY = "cq_theme";
  const MOTION_KEY = "cq_motion";

  const DEFAULT_THEME = "dark";
  const DEFAULT_MOTION = "on";

  const root = document.documentElement;
  // Platform emblem (vector redraw of the certificate emblem) as the tab icon on every themed page.
  if (!document.querySelector('link[rel~="icon"]')) {
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.type = "image/svg+xml";
    icon.href = new URL("../assets/brand/codequest-logo.svg", document.currentScript.src).href;
    document.head.append(icon);
  }
  const THEME_ENHANCEMENTS_URL = new URL("../css/theme-enhancements.css", document.currentScript.src).href;

  function readStorage(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function saveStorage(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (error) {
      console.warn("Cody: Could not save preference:", error);
      return false;
    }
  }

  function getSavedTheme() {
    const saved = readStorage(THEME_KEY, DEFAULT_THEME);
    return saved === "light" ? "light" : "dark";
  }

  function getSavedMotion() {
    const saved = readStorage(MOTION_KEY, DEFAULT_MOTION);
    return saved === "off" ? "off" : "on";
  }

  function updateThemeMeta(theme) {
    const meta = document.querySelector(
      'meta[name="theme-color"]'
    );

    if (!meta) return;

    meta.setAttribute(
      "content",
      theme === "light" ? "#F5F7FC" : "#080B18"
    );
  }

  function dispatchPreferenceEvent(name, detail) {
    document.dispatchEvent(
      new CustomEvent(name, { detail })
    );
  }

  function applyTheme(theme) {
    const safeTheme = theme === "light" ? "light" : "dark";

    root.dataset.theme = safeTheme;
    root.style.colorScheme = safeTheme;

    updateThemeMeta(safeTheme);

    dispatchPreferenceEvent("cq:themechange", {
      theme: safeTheme
    });

    return safeTheme;
  }

  function saveTheme(theme) {
    const safeTheme = theme === "light" ? "light" : "dark";

    saveStorage(THEME_KEY, safeTheme);

    return applyTheme(safeTheme);
  }

  function toggleTheme() {
    const currentTheme =
      root.dataset.theme || getSavedTheme();

    const nextTheme =
      currentTheme === "dark" ? "light" : "dark";

    return saveTheme(nextTheme);
  }

  function applyMotion(mode) {
    const safeMode = mode === "off" ? "off" : "on";

    root.dataset.motion = safeMode;

    dispatchPreferenceEvent("cq:motionchange", {
      motion: safeMode
    });

    return safeMode;
  }

  function saveMotion(mode) {
    const safeMode = mode === "off" ? "off" : "on";

    saveStorage(MOTION_KEY, safeMode);

    return applyMotion(safeMode);
  }

  function toggleMotion() {
    const currentMotion =
      root.dataset.motion || getSavedMotion();

    const nextMotion =
      currentMotion === "on" ? "off" : "on";

    return saveMotion(nextMotion);
  }

  // A page can pin its theme with <html data-theme-lock="light|dark">;
  // locked pages ignore the saved preference and stay on their design.
  function getLockedTheme() {
    const locked = root.dataset.themeLock;
    return locked === "light" || locked === "dark" ? locked : null;
  }

  function applySavedPreferences() {
    applyTheme(getLockedTheme() || getSavedTheme());
    applyMotion(getSavedMotion());
  }

  // تطبيق الإعدادات قبل عرض الصفحة قدر الإمكان.
  applySavedPreferences();

  // بعض الصفحات تحمّل هذا الملف قبل وسم theme-color؛ حدّثه بعد اكتمال head.
  document.addEventListener(
    "DOMContentLoaded",
    function () {
      updateThemeMeta(root.dataset.theme || getSavedTheme());
    },
    { once: true }
  );

  function installThemeEnhancements() {
    if (document.getElementById("cqThemeEnhancements")) return;
    const stylesheet = document.createElement("link");
    stylesheet.id = "cqThemeEnhancements";
    stylesheet.rel = "stylesheet";
    stylesheet.href = THEME_ENHANCEMENTS_URL;
    document.head.append(stylesheet);
  }

  // Keep shared theme styling without injecting a control into every page.
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", installThemeEnhancements, { once: true });
  } else {
    installThemeEnhancements();
  }

  // مزامنة الإعدادات بين تبويبات المتصفح.
  window.addEventListener("storage", function (event) {
    if (event.key === THEME_KEY && !getLockedTheme()) {
      applyTheme(
        event.newValue === "light" ? "light" : "dark"
      );
    }

    if (event.key === MOTION_KEY) {
      applyMotion(
        event.newValue === "off" ? "off" : "on"
      );
    }

    // عند مسح localStorage بالكامل.
    if (event.key === null) {
      applySavedPreferences();
    }
  });

  // واجهة موحدة لباقي ملفات Cody Academy.
  window.CodyTheme = Object.freeze({
    get: getSavedTheme,
    apply: applyTheme,
    save: saveTheme,
    toggle: toggleTheme
  });

  window.CodyMotion = Object.freeze({
    get: getSavedMotion,
    apply: applyMotion,
    save: saveMotion,
    toggle: toggleMotion
  });

  // Load the shared optional audio and rewards layer on every themed page.
  if (!document.querySelector("script[data-cq-platform-audio]")) {
    const audioScript = document.createElement("script");
    audioScript.src = new URL("game-audio.js", document.currentScript.src).href;
    audioScript.dataset.cqPlatformAudio = "true";
    audioScript.defer = true;
    document.head.append(audioScript);
  }

})();