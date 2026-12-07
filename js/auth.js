
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  updateProfile,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithRedirect,
  signInWithPopup,
  getRedirectResult
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";

import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  collection,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-firestore.js";

import { auth, db, functions, authPersistenceReady } from "./firebase-config.js";
import { pingEvent } from "./usage-ping.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-functions.js";

const USERS_COLLECTION = "users";
const MIN_PASSWORD_LENGTH = 6;
const MAX_NAME_LENGTH = 50;

const SUPPORTED_LANGUAGES = [
  "python",
  "javascript",
  "cpp",
  "java"
];

function normalizeEmail(email) {
  return String(email ?? "").trim().toLowerCase();
}

function normalizeName(name) {
  return String(name ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, MAX_NAME_LENGTH);
}

function validateEmail(email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("البريد الإلكتروني غير صحيح.");
  }
}

function validatePassword(password) {
  if (
    typeof password !== "string" ||
    password.length < MIN_PASSWORD_LENGTH
  ) {
    throw new Error("كلمة المرور يجب أن تكون 6 أحرف على الأقل.");
  }
}

function validateName(name) {
  if (name.length < 2) {
    throw new Error("الاسم يجب أن يتكون من حرفين على الأقل.");
  }
}

function validateLanguage(language) {
  if (!SUPPORTED_LANGUAGES.includes(language)) {
    throw new Error("لغة البرمجة غير مدعومة.");
  }
}

function validateLessonPosition(chapter, lesson) {
  if (
    !Number.isSafeInteger(chapter) ||
    chapter < 0 ||
    !Number.isSafeInteger(lesson) ||
    lesson < 0
  ) {
    throw new Error("بيانات الدرس غير صحيحة.");
  }
}

// Stored when the account has no name yet; the UI shows «أهلًا بك» instead of it.
export const NO_NAME_LABEL = "حساب CodeQuest";

// True when the account has no name of its own yet (never set, or carrying the older placeholder).
export function unsetName(value) {
  const v = String(value || "").trim();
  return !v || v === NO_NAME_LABEL || v === "متعلم";
}

export function authError(error) {
  const messages = {
    "auth/invalid-email": "البريد الإلكتروني غير صحيح.",
    "auth/missing-email": "أدخل البريد الإلكتروني.",
    "auth/missing-password": "أدخل كلمة المرور.",
    "auth/invalid-credential":
      "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    "auth/user-not-found": "لا يوجد حساب بهذه البيانات.",
    "auth/wrong-password": "كلمة المرور غير صحيحة.",
    "auth/email-already-in-use":
      "البريد الإلكتروني مسجل بالفعل.",
    "auth/weak-password": "اختر كلمة مرور أقوى.",
    "auth/too-many-requests":
      "محاولات كثيرة. حاول مرة أخرى لاحقًا.",
    "auth/network-request-failed":
      "تحقق من اتصال الإنترنت.",
    "auth/operation-not-allowed":
      "طريقة تسجيل الحساب غير مفعّلة في Firebase.",
    "auth/unauthorized-domain":
      "نطاق الموقع غير مسموح به في إعدادات Firebase Authentication.",
    "auth/invalid-api-key":
      "إعداد الاتصال بـ Firebase غير صحيح. راجع إعدادات المشروع.",
    "auth/app-not-authorized":
      "هذا التطبيق غير مصرح له باستخدام مشروع Firebase الحالي.",
    "auth/internal-error":
      "حدث خطأ داخلي أثناء الاتصال بخدمة تسجيل الدخول. حاول مرة أخرى.",
    "auth/user-disabled": "هذا الحساب غير مفعّل.",
    "auth/account-exists-with-different-credential":
      "هذا البريد مرتبط بالفعل بطريقة تسجيل دخول أخرى. سجّل الدخول بالطريقة القديمة أولًا؛ لن ننشئ حسابًا جديدًا حتى لا نفقد تقدمك.",
    "auth/cancelled-popup-request":
      "تم إلغاء طلب تسجيل الدخول. حاول مرة أخرى.",
    "auth/popup-closed-by-user":
      "لم يكتمل تسجيل الدخول لأن نافذة Google أُغلقت. يمكن الضغط على الزر مرة أخرى وإكمال الخطوات.",
    "auth/popup-blocked":
      "المتصفح منع نافذة Google المنبثقة. يلزم السماح بالنوافذ المنبثقة لهذا الموقع أو فتحه في Chrome.",
    "auth/web-storage-unsupported":
      "المتصفح لا يسمح بحفظ جلسة تسجيل الدخول. يلزم فتح الموقع في Chrome والتأكد من تفعيل ملفات تعريف الارتباط.",
    "auth/invalid-action-code":
      "الرابط غير صالح أو انتهت صلاحيته.",
    "auth/expired-action-code":
      "انتهت صلاحية الرابط. اطلب رابطًا جديدًا.",
    "permission-denied":
      "لا توجد صلاحية للوصول إلى هذه البيانات.",
    "firestore/permission-denied":
      "لا توجد صلاحية للوصول إلى بيانات الحساب. راجع قواعد Firestore.",
    "firestore/unavailable":
      "خدمة قاعدة البيانات غير متاحة حاليًا.",
    "failed-precondition":
      "إعداد مطلوب في Firebase غير مكتمل. راجع إعدادات الخدمة.",
    "deadline-exceeded":
      "استغرق الاتصال بـ Firebase وقتًا أطول من اللازم. تحقق من الإنترنت وحاول مجددًا.",
    "unauthenticated":
      "انتهت جلسة تسجيل الدخول. سجّل الدخول مرة أخرى.",
    "unavailable": "الخدمة غير متاحة حاليًا."
  };

  return messages[error?.code] ||
    error?.message ||
    "حدث خطأ غير متوقع. حاول مرة أخرى.";
}

function normalizeError(error) {
  if (error instanceof Error && !error.code) {
    return error;
  }

  const normalized = new Error(authError(error), {
    cause: error instanceof Error ? error : undefined
  });

  if (typeof error?.code === "string") {
    normalized.code = error.code;
  }

  // Preserve structured context while wrapping Firebase SDK errors.
  if (typeof error?.profileStage === "string") {
    normalized.profileStage = error.profileStage;
  }
  if (typeof error?.accountCreated === "boolean") {
    normalized.accountCreated = error.accountCreated;
  }

  return normalized;
}

/**
 * إنشاء ملف الحساب إذا لم يكن موجودًا.
 */
export async function ensureUserProfile(user) {
  if (!user?.uid) {
    throw new Error("تعذر تحديد الحساب الحالي.");
  }

  let profileStage = "read";

  try {
    const profileRef = doc(
      db,
      USERS_COLLECTION,
      user.uid
    );

    const snapshot = await getDoc(profileRef);

    if (snapshot.exists()) {
      return {
        uid: user.uid,
        ...snapshot.data()
      };
    }

    const suggestedName = user.displayName || "";
    const normalizedName = normalizeName(suggestedName);

    // No default name: the profile field still needs a value the rules accept, so it holds a neutral
    // label that the interface treats as "the student has not set a name yet".
    const displayName =
      normalizedName.length >= 2
        ? normalizedName
        : NO_NAME_LABEL;

    const profile = {
      uid: user.uid,
      displayName,
      email: normalizeEmail(user.email),

      // أرصدة الحساب.
      xp: 0,
      stars: 0,
      coins: 0,
      level: 1,

      // إحصائيات التعلم.
      completedLessons: 0,
      completedProjects: 0,
      streak: 0,

      languageProgress: {
        python: 0,
        javascript: 0,
        cpp: 0,
        java: 0
      },

      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };

    profileStage = "create";
    await setDoc(profileRef, profile);

    return {
      ...profile,
      uid: user.uid
    };
  } catch (error) {
    const normalized = normalizeError(error);
    normalized.profileStage = profileStage;
    throw normalized;
  }
}

/**
 * إنشاء حساب جديد.
 */
export async function registerUser(name, email, password) {
  await authPersistenceReady;
  const cleanName = normalizeName(name);
  const cleanEmail = normalizeEmail(email);

  validateName(cleanName);
  validateEmail(cleanEmail);
  validatePassword(password);

  let credential = null;
  let registrationStage = "auth-profile";

  try {
    credential = await createUserWithEmailAndPassword(
      auth,
      cleanEmail,
      password
    );

    registrationStage = "auth-profile";
    await updateProfile(credential.user, {
      displayName: cleanName
    });

    registrationStage = "firestore-profile";
    await ensureUserProfile(credential.user);

    return credential.user;
  } catch (error) {
    const normalized = normalizeError(error);

    // Authentication may succeed before the Firestore profile write fails.
    // Preserve this state so the UI can guide the learner to sign in again;
    // loginUser() retries ensureUserProfile() for the authenticated account.
    if (credential?.user?.uid) {
      normalized.accountCreated = true;
      normalized.profileStage = normalized.profileStage || registrationStage;
    }

    throw normalized;
  }
}

/**
 * تحديث اسم العرض في Firebase Authentication وملف Firestore.
 */
export async function updateCurrentUserName(name, expectedUid = null) {
  const cleanName = normalizeName(name);
  validateName(cleanName);

  const user = auth.currentUser;
  if (!user?.uid) throw new Error("سجّل الدخول أولًا لتعديل الاسم.");
  if (expectedUid && user.uid !== expectedUid) {
    throw new Error("تغيّر الحساب قبل حفظ الاسم؛ أُوقفت العملية لحماية بيانات الحساب.");
  }

  const targetUid = user.uid;

  try {
    await updateProfile(user, { displayName: cleanName });
  } catch (error) {
    throw normalizeError(error);
  }

  // لا نكتب في ملف Firestore إذا تبدلت جلسة الدخول أثناء تحديث Auth.
  if (auth.currentUser?.uid !== targetUid) {
    throw new Error("تغيّر الحساب أثناء حفظ الاسم؛ لم يتم تحديث ملف الحساب الآخر.");
  }

  try {
    await updateDoc(doc(db, USERS_COLLECTION, targetUid), {
      displayName: cleanName,
      updatedAt: serverTimestamp()
    });
  } catch (error) {
    const normalized = normalizeError(error);
    normalized.message = "تم تحديث اسم تسجيل الدخول، لكن تعذر مزامنته مع ملف التعلم. تحقق من اتصال Firestore ثم حاول حفظ الاسم مرة أخرى.";
    throw normalized;
  }

  return cleanName;
}

/**
 * تسجيل الدخول.
 */
export async function loginUser(email, password) {
  await authPersistenceReady;
  const cleanEmail = normalizeEmail(email);

  validateEmail(cleanEmail);

  // Login must validate presence only. Password length policies belong to
  // account creation; older accounts may have a different configured policy.
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("أدخل كلمة المرور.");
  }

  try {
    const credential = await signInWithEmailAndPassword(
      auth,
      cleanEmail,
      password
    );

    await ensureUserProfile(credential.user);

    return credential.user;
  } catch (error) {
    throw normalizeError(error);
  }
}

/**
 * بدء تسجيل الدخول باستخدام Google عبر إعادة التوجيه، وهو المسار الأنسب
 * لتفادي قيود النوافذ المنبثقة على متصفحات الهاتف.
 */
export function isMobileBrowser() {
  try {
    const ua = String(globalThis.navigator?.userAgent || "");
    if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
    return Boolean(globalThis.matchMedia?.("(pointer: coarse)")?.matches);
  } catch (_) {
    return false;
  }
}

export async function signInWithGoogle() {
  await authPersistenceReady;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });

    // Prefer a popup: it returns the credential directly to this page and
    // avoids redirect-helper storage restrictions on hosted subdomains.
    try {
      const credential = await signInWithPopup(auth, provider);
      // نجح الدخول من النافذة المنبثقة، فمفيش تحويل معلّق محتاج متابعة.
      clearGoogleRedirectPending();
      await ensureUserProfile(credential.user);
      return credential.user;
    } catch (popupError) {
      const fallbackCodes = new Set([
        "auth/popup-blocked",
        "auth/operation-not-supported-in-this-environment"
      ]);

      // On phones the popup is often closed by the browser when the user
      // switches tabs or apps, which reports popup-closed-by-user even
      // though nobody cancelled. Continue with the redirect flow there.
      if (isMobileBrowser()) {
        fallbackCodes.add("auth/popup-closed-by-user");
        fallbackCodes.add("auth/cancelled-popup-request");
      }

      if (!fallbackCodes.has(popupError?.code)) {
        throw popupError;
      }

      // Some mobile/in-app browsers block popups. Keep redirect as fallback.
      markGoogleRedirectPending();
      await signInWithRedirect(auth, provider);
      return null;
    }
  } catch (error) {
    throw normalizeError(error);
  }
}

const GOOGLE_REDIRECT_FLAG = "cq_google_redirect_pending";

function markGoogleRedirectPending() {
  try { sessionStorage.setItem(GOOGLE_REDIRECT_FLAG, "1"); } catch { /* storage unavailable */ }
}

function clearGoogleRedirectPending() {
  try { sessionStorage.removeItem(GOOGLE_REDIRECT_FLAG); } catch { /* storage unavailable */ }
}

/**
 * هل وصل الطالب إلى الصفحة عائدًا من تحويل Google؟
 * نستخدم هذا لنعرض رسالة خطأ فقط في حالة العودة من التحويل،
 * حتى لا تظهر رسالة حمراء لمن فتح الصفحة عاديًا ولم يكمل تسجيل الدخول بـ Google.
 */
export function googleRedirectReturned() {
  try {
    if (sessionStorage.getItem(GOOGLE_REDIRECT_FLAG) === "1") return true;
  } catch { /* storage unavailable */ }
  try {
    const params = new URLSearchParams(location.search);
    return params.has("authType") || (params.has("apiKey") && params.has("redirectUrl"));
  } catch {
    return false;
  }
}

/**
 * استكمال نتيجة Google بعد العودة من صفحة Google.
 * لا ننشئ ملفًا جديدًا إذا كان ملف UID موجودًا بالفعل، وبذلك يبقى التقدم كما هو.
 */
export async function completeGoogleRedirect() {
  await authPersistenceReady;
  try {
    // getRedirectResult may return null when Firebase has already restored
    // the persisted session (for example, after a browser storage hand-off).
    // Wait until Auth has finished its initial session check before deciding
    // that the learner is not signed in.
    const result = await getRedirectResult(auth);
    await auth.authStateReady();

    const user = result?.user || auth.currentUser;
    if (!user?.uid) return null;

    await ensureUserProfile(user);
    return user;
  } catch (error) {
    const normalized = normalizeError(error);
    // نحتفظ بعلامة إن كان فيه جلسة مسجّلة وقت الفشل، حتى تعرض الصفحة رسالة
    // للطالب المسجّل بدل ما تفشل بصمت.
    try { normalized.hadSession = Boolean(auth.currentUser); } catch { /* ignore */ }
    throw normalized;
  } finally {
    clearGoogleRedirectPending();
  }
}

/**
 * إرسال رابط إعادة تعيين كلمة المرور.
 */
export async function resetPassword(email) {
  const cleanEmail = normalizeEmail(email);

  validateEmail(cleanEmail);

  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (error) {
    throw normalizeError(error);
  }
}

/**
 * تسجيل الخروج ومسح مسودات الجلسة.
 */
export async function logoutUser() {
  try {
    await signOut(auth);
    try { localStorage.removeItem("cq_server_pilot"); } catch { /* storage unavailable */ }

    const sessionKeys = [
      "currentProjectId",
      "currentProjectName",
      "playgroundCode",
      "playgroundLang",
      "playgroundOwnerUid"
    ];

    for (const key of sessionKeys) {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // تجاهل تعذر الوصول إلى sessionStorage.
      }
    }
  } catch (error) {
    throw normalizeError(error);
  }
}

/**
 * انتظار تأكيد حالة تسجيل الدخول.
 */
export async function requireUser() {
  await authPersistenceReady;

  // Wait for the SDK's first authoritative state before deciding anything.
  // A transient null (storage still opening, token refresh in flight) must never
  // read as "signed out": that is what sent signed-in learners back to the form.
  try { await auth.authStateReady(); } catch { /* fall through to the listener */ }
  if (auth.currentUser?.uid) return auth.currentUser;

  return new Promise((resolve, reject) => {
    let unsubscribe = null;
    let settled = false;
    let cleanupPending = false;

    function finish(callback, value) {
      if (settled) return;

      settled = true;

      if (unsubscribe) {
        unsubscribe();
      } else {
        cleanupPending = true;
      }

      callback(value);
    }

    unsubscribe = onAuthStateChanged(
      auth,
      user => {
        if (user) {
          finish(resolve, user);
        } else {
          finish(
            reject,
            new Error("يجب تسجيل الدخول أولًا.")
          );
        }
      },
      error => {
        finish(reject, normalizeError(error));
      }
    );

    if (cleanupPending && unsubscribe) {
      unsubscribe();
    }
  });
}

/**
 * إرجاع المستخدم الحالي.
 */
export function getCurrentUser() {
  return auth.currentUser;
}

/**
 * Read the authenticated user's cloud profile, including trusted XP and stars.
 */
export async function getUserProfile() {
  const user = await requireUser();
  const profileRef = doc(db, USERS_COLLECTION, user.uid);
  const snapshot = await getDoc(profileRef);

  if (!snapshot.exists()) {
    throw new Error("لم يتم العثور على ملف الحساب.");
  }

  return {
    uid: user.uid,
    ...snapshot.data()
  };
}

function getLessonDocumentId(language, chapter, lesson) {
  return `${language}_${chapter}_${lesson}`;
}

/**
 * حفظ حالة إكمال الدرس في:
 * users/{uid}/lessonProgress/{language_chapter_lesson}
 */
export async function saveLessonProgress({
  language,
  chapter,
  lesson,
  completed = true,
  expectedUid = null
}) {
  validateLanguage(language);
  validateLessonPosition(chapter, lesson);

  if (typeof completed !== "boolean") {
    throw new Error("حالة إكمال الدرس غير صحيحة.");
  }

  const user = await requireUser();

  if (!user?.uid) {
    throw new Error("سجّل الدخول أولًا لحفظ التقدم.");
  }

  if (expectedUid && user.uid !== expectedUid) {
    throw new Error("تغيّر الحساب أثناء مزامنة التقدم؛ أُوقفت العملية لحماية بيانات الحساب.");
  }

  try {
    if (!completed) {
      throw new Error("لا يمكن إلغاء إنجاز موثّق من خلال مسار الحفظ.");
    }

    const saveVerifiedLessonProgress = httpsCallable(
      functions,
      "saveVerifiedLessonProgress",
      { timeout: 30000 }
    );
    const response = await saveVerifiedLessonProgress({
      language,
      chapter,
      lesson
    });
    const data = response?.data || {};

    if (data.success !== true || data.completed !== true) {
      throw new Error("لم يؤكد الخادم حفظ تقدم الدرس.");
    }

    pingEvent("lesson", language, chapter, lesson);
    return {
      id: data.id || getLessonDocumentId(language, chapter, lesson),
      language,
      chapter,
      lesson,
      completed: true
    };
  } catch (error) {
    throw normalizeError(error);
  }
}

/**
 * مزامنة المكافآت التي ثبت اجتيازها على الخادم، ثم إعادة أرصدة الحساب الموثوقة.
 * العملية آمنة عند تكرارها لأن الخادم يمنع منح المكافأة أكثر من مرة.
 */
export async function syncTrustedLessonRewards() {
  const user = await requireUser();
  if (!user?.uid) {
    throw new Error("سجّل الدخول أولًا لمزامنة المكافآت.");
  }

  const expectedUid = user.uid;
  const syncRewards = httpsCallable(
    functions,
    "syncExistingLessonRewards",
    { timeout: 120000 }
  );
  const response = await syncRewards({});
  const data = response?.data;

  if (auth.currentUser?.uid !== expectedUid) {
    throw new Error("تغيّر الحساب أثناء مزامنة المكافآت؛ لم نعرض رصيد حساب آخر.");
  }
  if (data?.success !== true) {
    throw new Error(data?.message || "تعذرت مزامنة مكافآت الحساب.");
  }
  if (!Number.isSafeInteger(data.xp) || data.xp < 0 ||
      !Number.isSafeInteger(data.stars) || data.stars < 0) {
    throw new Error("أعاد الخادم أرصدة مكافآت غير صالحة.");
  }

  // Callable returns the trusted profile balances; avoid a second Firestore read.
  return data;
}

/**
 * جلب الدروس المكتملة للغة محددة.
 */
export async function getLessonProgress(language) {
  validateLanguage(language);

  const user = await requireUser();

  if (!user?.uid) {
    throw new Error("سجّل الدخول أولًا لعرض التقدم.");
  }

  try {
    const progressCollection = collection(
      db,
      USERS_COLLECTION,
      user.uid,
      "lessonProgress"
    );

    const snapshot = await getDocs(progressCollection);

    return snapshot.docs
      .map(item => ({
        id: item.id,
        ...item.data()
      }))
      .filter(item => item.language === language)
      .filter(item =>
        Number.isSafeInteger(item.chapter) &&
        item.chapter >= 0 &&
        Number.isSafeInteger(item.lesson) &&
        item.lesson >= 0 &&
        item.completed === true
      );
  } catch (error) {
    throw normalizeError(error);
  }
}
