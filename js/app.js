import { db } from "./firebase-config.js";
import { getWallet } from "./wallet.js";

import {
  logoutUser,
  requireUser,
  getCurrentUser,
  ensureUserProfile
} from "./auth.js";

import {
  doc,
  collection,
  query,
  where,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";

import {
  getAllAvatars,
  renderAvatar,
  installAvatarStyles
} from "./avatars.js";

/*
 * Cody Academy — Application Controller
 * Authentication, Firestore synchronization,
 * user progress, XP, coins, stars and avatars.
 */

const PUBLIC_PAGES = new Set([
  "index.html",
  "login.html",
  "signup.html",
  "register.html",
  "forgot-password.html",
  "reset-password.html"
]);

const LANGUAGES = {
  python: {
    file: "./json/python_curriculum.json",
    selector: ".course-python .course-progress"
  },

  javascript: {
    file: "./json/js_curriculum.json",
    selector: ".course-javascript .course-progress"
  },

  cpp: {
    file: "./json/cpp_curriculum.json",
    selector: ".course-cpp .course-progress"
  },

  java: {
    file: "./json/java_curriculum.json",
    selector: ".course-java .course-progress"
  }
};

const DEFAULT_AVATAR = "cody";

/* =========================================
   General helpers
========================================= */

function currentPage() {
  return location.pathname.split("/").pop() || "index.html";
}

function showToast(message, type = "info") {
  let container = document.getElementById("toast-container");

  if (!container) {
    container = document.createElement("div");
    container.id = "toast-container";

    container.setAttribute("role", "status");
    container.setAttribute("aria-live", "polite");

    container.style.cssText =
      "position:fixed;bottom:20px;left:20px;z-index:9999;" +
      "display:flex;flex-direction:column;gap:10px;" +
      "max-width:calc(100vw - 40px)";

    document.body.appendChild(container);
  }

  const toast = document.createElement("div");

  const colors = {
    error: "#e74c3c",
    warning: "#f39c12",
    success: "#2ecc71",
    info: "#344054"
  };

  toast.setAttribute(
    "role",
    type === "error" ? "alert" : "status"
  );

  toast.style.cssText =
    "padding:12px 20px;border-radius:12px;color:white;" +
    "font-size:14px;font-weight:600;overflow-wrap:anywhere;" +
    `background:${colors[type] || colors.info}`;

  toast.textContent = String(message);

  container.appendChild(toast);

  window.setTimeout(() => {
    toast.remove();

    if (!container.childElementCount) {
      container.remove();
    }
  }, 3500);
}

function setText(selector, value) {
  document.querySelectorAll(selector).forEach(element => {
    element.textContent = String(value ?? 0);
  });
}

function safeNumber(value) {
  const number = Number(value);

  return Number.isFinite(number) && number >= 0
    ? number
    : 0;
}

// Keep the last server-confirmed reward balance across page navigation.
// This lets Cody celebrate a reward earned inside a lesson after the learner
// returns to the dashboard, without celebrating on the first-ever load.
function readRewardSnapshot(uid) {
  if (!uid) return null;

  try {
    const raw = localStorage.getItem(`codequest_reward_snapshot_v1_${uid}`);
    if (!raw) return null;

    const value = JSON.parse(raw);
    if (
      !value ||
      !Number.isSafeInteger(value.xp) ||
      value.xp < 0 ||
      !Number.isSafeInteger(value.stars) ||
      value.stars < 0
    ) {
      return null;
    }

    return { xp: value.xp, stars: value.stars };
  } catch {
    return null;
  }
}

function writeRewardSnapshot(uid, rewards) {
  if (!uid || !rewards) return;

  try {
    localStorage.setItem(
      `codequest_reward_snapshot_v1_${uid}`,
      JSON.stringify({ xp: rewards.xp, stars: rewards.stars })
    );
  } catch (error) {
    // Reward animation is optional; storage restrictions must not affect learning.
    console.warn("تعذر حفظ ملخص المكافآت محليًا:", error);
  }
}

function getLoginRedirectUrl() {
  const page = currentPage();

  const safePage = /^[a-zA-Z0-9_-]+\.html$/.test(page)
    ? page
    : "dashboard.html";

  const next = safePage + location.search;

  return `login.html?next=${encodeURIComponent(next)}`;
}

/* =========================================
   Avatar system
========================================= */

function getUserAvatarId(userData = {}) {
  const avatars = getAllAvatars();

  const activeAvatar =
    typeof userData.activeAvatar === "string"
      ? userData.activeAvatar
      : DEFAULT_AVATAR;

  const inventory = Array.isArray(userData.inventory)
    ? userData.inventory
    : [];

  const selectedAvatar = avatars.find(avatar => {
    if (avatar.id !== activeAvatar) {
      return false;
    }

    if (!avatar.storeItem) {
      return true;
    }

    return inventory.includes(avatar.id);
  });

  return selectedAvatar?.id || DEFAULT_AVATAR;
}

function renderUserAvatar(userData = {}) {
  const dashboardContainer = document.getElementById(
    "dashboardAvatarArt"
  );

  const profileContainer = document.getElementById(
    "userAvatar"
  );

  if (!dashboardContainer && !profileContainer) {
    return;
  }

  installAvatarStyles();

  const avatarId = getUserAvatarId(userData);
  const avatarHTML = renderAvatar(avatarId);

  if (dashboardContainer) {
    dashboardContainer.innerHTML = avatarHTML;
  }

  if (profileContainer) {
    profileContainer.innerHTML = avatarHTML;
  }
}

/* =========================================
   Progress system
========================================= */

function setProgress(selector, value) {
  const percentage = Math.max(
    0,
    Math.min(100, safeNumber(value))
  );

  document.querySelectorAll(selector).forEach(bar => {
    const fill = bar.querySelector(".course-progress-fill");

    if (fill) {
      fill.style.width = `${percentage}%`;
    }

    bar.setAttribute("role", "progressbar");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-valuenow", String(percentage));

    const label = bar
      .closest(".course-card")
      ?.querySelector(".course-progress-info strong");

    if (label) {
      label.textContent = `${percentage}%`;
    }
  });
}

async function loadCurriculumTotals() {
  const totals = {};

  await Promise.all(
    Object.entries(LANGUAGES).map(async ([language, config]) => {
      try {
        const response = await fetch(config.file, {
          cache: "no-store",
          signal: AbortSignal.timeout(5000)
        });

        if (!response.ok) {
          throw new Error(
            `HTTP ${response.status}: ${config.file}`
          );
        }

        const curriculum = await response.json();

        if (!Array.isArray(curriculum.chapters)) {
          throw new Error("تنسيق المنهج غير صحيح.");
        }

        totals[language] = curriculum.chapters.map(chapter =>
          Array.isArray(chapter?.lessons)
            ? chapter.lessons.length
            : 0
        );

      } catch (error) {
        console.error(
          `تعذر تحميل منهج ${language}:`,
          error
        );

        totals[language] = null;
      }
    })
  );

  return totals;
}

function isValidCompletedLesson(item, totals) {
  if (!item || item.completed !== true) {
    return false;
  }

  const language = item.language;

  if (!Object.prototype.hasOwnProperty.call(
    LANGUAGES,
    language
  )) {
    return false;
  }

  if (
    !Number.isSafeInteger(item.chapter) ||
    !Number.isSafeInteger(item.lesson) ||
    item.chapter < 0 ||
    item.lesson < 0
  ) {
    return false;
  }

  const chapters = totals[language];

  if (!Array.isArray(chapters)) {
    return false;
  }

  if (item.chapter >= chapters.length) {
    return false;
  }

  return item.lesson < chapters[item.chapter];
}

/*
 * Python legacy curriculum:
 * 12 chapters × 4 lessons = 48 lessons.
 * Exam records (104 and 105) are not individual lesson completions.
 *
 * JavaScript and C++:
 * Use their JSON curriculum lesson counts.
 */

function calculateLessonStats(documents, totals) {
  const completedByLanguage = {
    python: new Set(),
    javascript: new Set(),
    cpp: new Set(),
    java: new Set()
  };

  for (const item of documents) {
    if (!item || item.completed !== true) {
      continue;
    }

    /* -------------------------------------
       Python legacy curriculum
    ------------------------------------- */

    if (item.language === "python") {
      const chapter = item.chapter;
      const lesson = item.lesson;

      if (
        !Number.isSafeInteger(chapter) ||
        chapter < 0 ||
        chapter >= 12
      ) {
        continue;
      }

      // Normal Python lessons: 0, 1, 2, 3.
      if (
        Number.isSafeInteger(lesson) &&
        lesson >= 0 &&
        lesson < 4
      ) {
        completedByLanguage.python.add(
          `${chapter}:${lesson}`
        );
      }

      continue;
    }

    /* -------------------------------------
       JavaScript, C++, and Java
    ------------------------------------- */

    if (!isValidCompletedLesson(item, totals)) {
      continue;
    }

    completedByLanguage[item.language].add(
      `${item.chapter}:${item.lesson}`
    );
  }

  /* -------------------------------------
     Calculate percentages
  ------------------------------------- */

  const percentages = {};

  let completedTotal = 0;

  for (const language of Object.keys(LANGUAGES)) {
    const completed =
      completedByLanguage[language].size;

    completedTotal += completed;

    let totalLessons;

    if (language === "python") {
      totalLessons = 12 * 4;
    } else {
      const chapters = totals[language];

      if (!Array.isArray(chapters)) {
        percentages[language] = null;
        continue;
      }

      totalLessons = chapters.reduce(
        (sum, count) => sum + count,
        0
      );
    }

    percentages[language] = totalLessons > 0
      ? Math.round((completed / totalLessons) * 100)
      : 0;
  }

  return {
    completedTotal,
    percentages
  };
}
/**
 * Read account-scoped lesson completions saved by lesson pages on this device.
 * These records are displayed as device-local progress only; Firestore remains
 * authoritative for synced progress and trusted rewards.
 */
// Pulls the lessons this account finished on any device into this device's record,
// so a screen that reads the device record sees the account's progress. Account first;
// a failed read leaves the device record as it was instead of showing a zero.
export async function hydrateLessonProgress(uid) {
  if (!uid) return { ok: false, added: 0 };
  try {
    const { hydrateAccountLessons } = await import("../learning-studio/progress-reader.mjs");
    return await hydrateAccountLessons({ uid });
  } catch (error) {
    console.warn("تعذر تحميل تقدم الحساب:", error);
    return { ok: false, added: 0 };
  }
}

export function readLocalLessonProgress(uid) {
  if (!uid) return [];

  const records = [];
  const readArray = key => {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(value) ? value : [];
    } catch (error) {
      console.warn("تعذر قراءة سجل التقدم المحلي:", key, error);
      return [];
    }
  };

  for (const language of ["python", "javascript", "cpp", "java"]) {
    for (const item of readArray(`codequest_lesson_progress_${uid}_${language}`)) {
      if (
        item?.completed === true &&
        Number.isSafeInteger(item.chapter) && item.chapter >= 0 &&
        Number.isSafeInteger(item.lesson) && item.lesson >= 0
      ) {
        records.push({ ...item, language, localOnly: true });
      }
    }
  }

  // Java lessons store account-scoped records by IDs such as "java-1-1".
  // These are displayed as local progress only and never grant cloud rewards.
  try {
    const javaProgress = JSON.parse(
      localStorage.getItem(`cody_java_progress_${uid}`) || "{}"
    );

    if (javaProgress && typeof javaProgress === "object" && !Array.isArray(javaProgress)) {
      for (const [lessonId, item] of Object.entries(javaProgress)) {
        const match = /^java-(\d+)-(\d+)$/.exec(lessonId);
        if (!match || item?.completed !== true) continue;

        records.push({
          language: "java",
          chapter: Number(match[1]) - 1,
          lesson: Number(match[2]) - 1,
          completed: true,
          localOnly: true
        });
      }
    }
  } catch (error) {
    console.warn("تعذر قراءة تقدم Java المحلي:", error);
  }

  // Python lesson page stores completed positions as "chapter_lesson"
  // with one-based chapters and zero-based lesson indexes.
  for (const key of readArray(`codequest_${uid}_cody_python_completed_lessons`)) {
    const match = /^(\d+)_(\d+)$/.exec(String(key));
    if (!match) continue;
    const chapter = Number(match[1]);
    const lesson = Number(match[2]);
    if (!Number.isSafeInteger(chapter) || chapter < 1 ||
        !Number.isSafeInteger(lesson) || lesson < 0 || lesson >= 4) continue;
    records.push({
      language: "python",
      chapter: chapter - 1,
      lesson,
      completed: true,
      localOnly: true
    });
  }

  return records;
}

/* =========================================
   Main application controller
========================================= */

export const App = {
  user: "",

  xp: 0,
  stars: 0,
  coins: 0,
  lastKnownRewards: null,

  currentUid: null,

  unsubscribeProfile: null,
  unsubscribeLessonProgress: null,
  unsubscribeProjects: null,

  initPromise: null,

  curriculumTotals: null,
  lessonStats: null,

  init() {
    if (!this.initPromise) {
      this.initPromise = this.initialize().catch(error => {
        console.error("App initialization error:", error);

        this.initPromise = null;
      });
    }

    return this.initPromise;
  },

  async initialize() {
    this.highlightNav();

    this.bindLogout();
    this.bindProtectedLinks();

    if (PUBLIC_PAGES.has(currentPage())) {
      return;
    }

    let user;

    try {
      user = await requireUser();

    } catch (error) {
      console.error(
        "Authentication verification failed:",
        error
      );

      location.replace(getLoginRedirectUrl());
      return;
    }

    if (!user?.uid) {
      location.replace(getLoginRedirectUrl());
      return;
    }

    this.currentUid = user.uid;
    const isCurrent = () => this.currentUid === user.uid && getCurrentUser()?.uid === user.uid;

    try {
      // Do not gate device-local progress on a Firestore profile read/write.
      // Existing profiles are still read by the listener below; creating a
      // missing profile is a separate, best-effort operation here.
      void ensureUserProfile(user).catch(error => {
        if (!isCurrent()) return;
        console.warn("Profile initialization error:", error);
        showToast("تعذر تهيئة ملف الحساب السحابي.", "warning");
      });

      await hydrateLessonProgress(user.uid);

      this.curriculumTotals = await loadCurriculumTotals();
      if (!isCurrent()) return;

      const updateProgress = (cloudDocuments, source) => {
        if (!isCurrent()) return;
        const merged = new Map();
        const keyFor = item => `${item.language}:${item.chapter}:${item.lesson}`;
        for (const item of readLocalLessonProgress(user.uid)) {
          merged.set(keyFor(item), item);
        }
        for (const item of cloudDocuments) {
          if (item?.completed === true) merged.set(keyFor(item), { ...item, localOnly: false });
        }

        const records = [...merged.values()];
        this.lessonStats = calculateLessonStats(records, this.curriculumTotals);
        this.updateLessonProgressUI();

        const localCount = calculateLessonStats(
          records.filter(item => item.localOnly), this.curriculumTotals
        ).completedTotal;
        const incomplete = Object.values(this.lessonStats.percentages).includes(null);
        const messages = {
          loading: "جارٍ تحميل تقدم الحساب؛ يُعرض ما حُفظ على هذا الجهاز إن وُجد.",
          cache: "عرض آخر بيانات متاحة على الجهاز؛ المزامنة غير مؤكدة.",
          error: "تعذر تحميل تقدم الحساب؛ يُعرض ما حُفظ على هذا الجهاز إن وُجد.",
          server: localCount
            ? "يشمل العدد دروسًا محفوظة على هذا الجهاز فقط."
            : !incomplete && this.lessonStats.completedTotal === 0 ? "لا توجد دروس مكتملة بعد." : ""
        };
        setText(".js-lesson-progress-status", [messages[source],
          incomplete ? "تعذر تحميل بعض المناهج؛ قد يكون العدد غير مكتمل." : ""
        ].filter(Boolean).join(" "));
      };
      updateProgress([], "loading");

      // Prevent duplicate listeners if initialization is repeated.
      this.unsubscribeProfile?.();
      this.unsubscribeLessonProgress?.();
      this.unsubscribeProjects?.();

      /* -------------------------------------
         User profile listener
      ------------------------------------- */

      this.unsubscribeProfile = onSnapshot(
        doc(db, "users", user.uid),

        async snapshot => {
          if (!isCurrent() || !snapshot.exists()) return;

          const data = snapshot.data();

          {
            // No default name: the stored placeholder (or the older one) means the learner has not set a name,
            // and the page keeps its own neutral greeting.
            const rawName = String(data.displayName || user.displayName || "").trim();
            this.user = rawName && rawName !== "حساب CodeQuest" && rawName !== "متعلم" ? rawName : "";
          }

          // The wallet is the account's server-side balance, not a field on the profile
          // document. Read it from its one source; unknown values stay unknown.
          const w = await getWallet().catch(() => ({ known: false }));
          const nextXP = w.known ? w.xp : null;
          const nextStars = w.known ? w.stars : null;
          const previousRewards =
            this.lastKnownRewards || readRewardSnapshot(user.uid);

          this.xp = nextXP;
          this.stars = nextStars;
          this.coins = safeNumber(data.coins);

          // Firestore remains the source of truth. The stored snapshot is only
          // a previous-value marker so rewards earned on another page can be
          // celebrated when the learner returns to the dashboard.
          if (
            previousRewards &&
            Number.isFinite(nextXP) &&
            Number.isFinite(nextStars) &&
            (nextXP > previousRewards.xp || nextStars > previousRewards.stars)
          ) {
            window.dispatchEvent(new CustomEvent("codequest:cody-emotion", {
              detail: { emotion: "celebrate", reason: "reward-earned" }
            }));
          }

          this.lastKnownRewards = Number.isFinite(nextXP) ? { xp: nextXP, stars: nextStars } : this.lastKnownRewards;
          writeRewardSnapshot(user.uid, this.lastKnownRewards);
          this.updateUI(data);
        },

        error => {
          if (!isCurrent()) return;
          console.error(
            "Profile subscription error:",
            error
          );

          showToast(
            "تعذر تحديث بيانات الحساب.",
            "error"
          );
        }
      );

      /* -------------------------------------
         Saved projects listener
      ------------------------------------- */

      // Count the signed-in user's saved projects directly
      // from Firestore. This listener updates automatically
      // after project creation, editing, or deletion.

      this.unsubscribeProjects = onSnapshot(
        query(
          collection(db, "projects"),
          where("userId", "==", user.uid)
        ),

        snapshot => {
          if (!isCurrent()) return;
          setText(
            ".js-completed-projects",
            snapshot.size
          );
        },

        error => {
          if (!isCurrent()) return;
          console.error(
            "Saved projects subscription error:",
            error
          );

          showToast(
            "تعذر تحديث عدد المشروعات المحفوظة.",
            "error"
          );
        }
      );

      /* -------------------------------------
         Lesson progress listener
      ------------------------------------- */

      this.unsubscribeLessonProgress = onSnapshot(
        collection(
          db,
          "users",
          user.uid,
          "lessonProgress"
        ),

        { includeMetadataChanges: true },
        snapshot => {
          const cloudDocuments = snapshot.docs.map(item => item.data());
          const unconfirmed = snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites;
          updateProgress(cloudDocuments, unconfirmed ? "cache" : "server");
        },

        error => {
          if (!isCurrent()) return;
          console.error("Lesson progress error:", error);
          updateProgress([], "error");
        }
      );

    } catch (error) {
      if (!isCurrent()) return;
      console.error(
        "Profile initialization error:",
        error
      );

      showToast(
        "تعذر تحميل بيانات حسابك.",
        "error"
      );
    }
  },

  /* =====================================
     Update user interface
  ===================================== */

  updateUI(data = {}) {
    const known = Number.isFinite(this.xp) && Number.isFinite(this.stars);
    const totalXP = known ? this.xp : null;
    const level = known ? Math.floor(totalXP / 100) + 1 : null;
    const xpInLevel = known ? totalXP % 100 : 0;

    if (this.user) setText(".js-user-name", this.user);
    setText(".js-user-xp", known ? totalXP : "—");

    // Separate balances: stars are not coins.
    setText(".js-user-stars", known ? this.stars : "—");
    setText(".js-user-coins", this.coins);

    setText(".js-user-level", known ? level : "—");

    setText("#userLevel", known ? level : "—");
    setText("#currentXP", xpInLevel);
    setText("#currentXPLabel", known ? totalXP : "—");
    setText("#xpProgressText", `${xpInLevel}%`);

    renderUserAvatar(data);

    const progressBar = document.getElementById(
      "xpProgressBar"
    );

    if (progressBar) {
      progressBar.style.width = `${xpInLevel}%`;
    }

    const progressTrack = document.querySelector(
      ".profile-progress-track[role='progressbar']"
    );

    if (progressTrack) {
      progressTrack.setAttribute("aria-valuemin", "0");
      progressTrack.setAttribute("aria-valuemax", "100");
      progressTrack.setAttribute(
        "aria-valuenow",
        String(xpInLevel)
      );
    }

    if (!this.lessonStats) {
      setText(
        ".js-completed-lessons",
        safeNumber(data.completedLessons)
      );
    }

    // Saved projects are counted by the dedicated
    // Firestore listener, not by the user profile document.

    setText(
      ".js-learning-streak",
      safeNumber(data.streak)
    );

    if (!this.lessonStats) {
      const progress = data.languageProgress || {};

      for (const [language, config] of Object.entries(LANGUAGES)) {
        if (progress[language] !== undefined) {
          setProgress(
            config.selector,
            progress[language]
          );
        }
      }
    }
  },

  /* =====================================
     Update lesson progress interface
  ===================================== */

  updateLessonProgressUI() {
    if (!this.lessonStats) {
      return;
    }

    setText(
      ".js-completed-lessons",
      this.lessonStats.completedTotal
    );

    for (const [language, percentage] of Object.entries(
      this.lessonStats.percentages
    )) {
      if (percentage === null) {
        console.warn(
          `لم يتم حساب نسبة ${language} لتعذر تحميل المنهج.`
        );

        continue;
      }

      setProgress(
        LANGUAGES[language].selector,
        percentage
      );
    }
  },
  /* =====================================
     Protected navigation
  ===================================== */

  bindProtectedLinks() {
    document.querySelectorAll("[data-protected]").forEach(link => {
      if (!PUBLIC_PAGES.has(currentPage())) {
        return;
      }

      if (link.dataset.protectionBound === "true") {
        return;
      }

      link.dataset.protectionBound = "true";

      link.addEventListener("click", async event => {
        event.preventDefault();

        const destination = link.getAttribute("href");

        try {
          await requireUser();

          if (destination) {
            location.href = destination;
          }

        } catch {
          const next = destination || "dashboard.html";

          location.href =
            `login.html?next=${encodeURIComponent(next)}`;
        }
      });
    });
  },

  /* =====================================
     Logout
  ===================================== */

  bindLogout() {
    document.querySelectorAll(
      ".logout, #logoutButton"
    ).forEach(element => {

      if (element.dataset.logoutBound === "true") {
        return;
      }

      element.dataset.logoutBound = "true";

      element.addEventListener("click", async event => {
        event.preventDefault();

        if (element.dataset.logoutPending === "true") {
          return;
        }

        element.dataset.logoutPending = "true";

        element.setAttribute("aria-busy", "true");

        try {
          await logoutUser();

          location.replace("login.html");

        } catch (error) {
          console.error("Logout error:", error);

          delete element.dataset.logoutPending;

          element.removeAttribute("aria-busy");

          showToast(
            "تعذر تسجيل الخروج. حاول مرة أخرى.",
            "error"
          );
        }
      });
    });
  },

  /* =====================================
     Active navigation
  ===================================== */

  highlightNav() {
    const current = currentPage();

    document.querySelectorAll(
      ".nav-link, .mobile-nav a, .nav-item, .mobile-nav-item"
    ).forEach(link => {
      const href = link.getAttribute("href");

      if (!href || href === "#") {
        return;
      }

      try {
        const destination = new URL(
          href,
          location.href
        ).pathname.split("/").pop();

        const active = destination === current;

        link.classList.toggle("active", active);

        if (active) {
          link.setAttribute("aria-current", "page");
        } else {
          link.removeAttribute("aria-current");
        }

      } catch {
        // Ignore invalid navigation URLs.
      }
    });
  },

  /* =====================================
     Protected economy operations
  ===================================== */

  addXP() {
    throw new Error(
      "لا يمكن منح نقاط الخبرة من المتصفح."
    );
  },

  addCoins() {
    throw new Error(
      "لا يمكن تعديل العملات من المتصفح."
    );
  },

  /* =====================================
     Cleanup
  ===================================== */

  destroy() {
    this.unsubscribeProfile?.();
    this.unsubscribeProfile = null;

    this.unsubscribeLessonProgress?.();
    this.unsubscribeLessonProgress = null;

    this.unsubscribeProjects?.();
    this.unsubscribeProjects = null;

    this.currentUid = null;

    this.xp = 0;
    this.stars = 0;
    this.coins = 0;
    this.lastKnownRewards = null;

    this.lessonStats = null;
    this.curriculumTotals = null;

    this.initPromise = null;
  }
};

/* =========================================
   Application startup
========================================= */

if (document.readyState === "loading") {
  document.addEventListener(
    "DOMContentLoaded",
    () => App.init(),
    { once: true }
  );

} else {
  App.init();
}