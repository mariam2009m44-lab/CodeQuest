
import { functions } from "./firebase-config.js";

import {
  httpsCallable
} from "https://www.gstatic.com/firebasejs/10.8.1/firebase-functions.js";

import { auth } from "./firebase-config.js";
import { requireUser } from "./auth.js";

const PRODUCTION_CODE_RUNNER_URL =
  "https://codequest.mariam2009m44.workers.dev";

const PREVIEW_CODE_RUNNER_URL =
  "https://fix-cloudflare-code-runner-codequest.mariam2009m44.workers.dev";

// Cloudflare Pages preview builds use a hash-prefixed hostname, for example
// abc123.codequest-preview.pages.dev. Match the suffix, not one exact host.
const currentHost = window.location.hostname.toLowerCase();
const isPagesPreview =
  currentHost === "codequest-preview.pages.dev" ||
  currentHost.endsWith(".codequest-preview.pages.dev");
const isLocalDevelopment =
  currentHost === "localhost" || currentHost === "127.0.0.1";

const CODE_RUNNER_URL = isPagesPreview || isLocalDevelopment
  ? PREVIEW_CODE_RUNNER_URL
  : PRODUCTION_CODE_RUNNER_URL;

// The code runner answers with short machine codes. A learner must never see one of those in English,
// so every known code gets its own Arabic sentence and anything else falls back to the Arabic default.
const RUNNER_TEXT = {
  executor_unavailable: "خدمة تشغيل الأكواد مشغولة دلوقتي. استنى لحظة وجرب تاني.",
  bad_code: "الكود فاضي أو أطول من المسموح. اختصر الكود وجرب تاني.",
  verification_limit_reached: "وصلت للحد اليومي لتشغيل الأكواد. جرب تاني بكرة.",
  rate_limited: "طلبات كتير في وقت قصير. استنى دقيقة وجرب تاني.",
  forbidden: "مالكش صلاحية للطلب ده.",
  not_found: "مفيش نتيجة للطلب ده."
};
function runnerText(code, fallback) {
  const key = String(code || "").trim();
  if (RUNNER_TEXT[key]) return RUNNER_TEXT[key];
  return /[\u0600-\u06FF]/.test(key) ? key : fallback;
}

const verifyJavaCallable = httpsCallable(
  functions,
  "verifyJavaChallenge",
  // The callable allows 60 seconds server-side; leave a small client margin.
  { timeout: 65000 }
);

const checkQuizCallable = httpsCallable(
  functions,
  "checkQuizAnswer",
  { timeout: 30000 }
);

const verifyJavaQuizCallable = httpsCallable(
  functions,
  "verifyJavaQuizAnswer",
  { timeout: 30000 }
);

const ALLOWED_LANGUAGES = new Set([
  "javascript",
  "python",
  "cpp",
  "java"
]);

export async function runCodeOnServer(language, code, stdin = "") {
  if (!ALLOWED_LANGUAGES.has(language)) {
    throw new Error("لغة البرمجة غير مدعومة.");
  }

  if (typeof code !== "string" || !code.trim()) {
    throw new Error("اكتب الكود أولًا قبل التشغيل.");
  }

  if (code.length > 50000) {
    throw new Error("حجم الكود أكبر من الحد المسموح.");
  }

  if (typeof stdin !== "string" || stdin.length > 10000) {
    throw new Error("بيانات الإدخال طويلة جدًا أو غير صالحة.");
  }

  const controller=new AbortController();
  let timeoutId;
  const deadline=new Promise((_,reject)=>{timeoutId=setTimeout(()=>{controller.abort();const error=new Error("تأخر خادم تشغيل الأكواد. الكود محفوظ في المحرر؛ حاول مرة أخرى.");error.name="TimeoutError";reject(error);},45000)});
  try {
    const user = await Promise.race([Promise.resolve(auth.currentUser || requireUser()),deadline]);
    const idToken = await Promise.race([user.getIdToken(),deadline]);

    const response = await Promise.race([fetch(`${CODE_RUNNER_URL}/api/code/run`, {
      signal:controller.signal,
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${idToken}`
      },
      body: JSON.stringify({
        language,
        code,
        stdin
      })
    }),deadline]);

    let result;

    try {
      result = await Promise.race([response.json(),deadline]);
    } catch (error) {
      if(error?.name === "TimeoutError")throw error;
      throw new Error("وصل رد غير مفهوم من خدمة تشغيل الأكواد.");
    }

    if (!response.ok) {
      if (response.status === 401) {
        throw new Error("انتهت جلسة تسجيل الدخول. سجّل الدخول مرة أخرى.");
      }

      throw new Error(
        runnerText(result?.message, "خدمة تشغيل الأكواد غير متاحة حاليًا.")
      );
    }

    if (!result || typeof result.ok !== "boolean") {
      throw new Error(
        runnerText(result?.message, "لم تصل نتيجة صحيحة من خدمة تشغيل الأكواد.")
      );
    }

    // Judge0 status 13 is an execution-service failure, not a syntax error
    // in the learner's program. Explain this distinction in every editor.
    if (
      result.errorCode === "JUDGE0_INTERNAL_ERROR" ||
      Number(result.statusId) === 13 ||
      String(result.status || "").toLowerCase().includes("internal error")
    ) {
      result.message = "أبلغ خادم التنفيذ عن خطأ داخلي. هذا خطأ في خدمة التشغيل الخارجية وليس تشخيصًا لخطأ في كودك. انتظر قليلًا ثم أعد المحاولة.";
      result.status = "خطأ داخلي في خدمة التنفيذ";
      result.errorCode = "JUDGE0_INTERNAL_ERROR";
    }

    return result;
  } catch (error) {
    console.error("Code execution error:", error);

    if (error instanceof Error && error.message) {
      throw error;
    }

    throw new Error(
      "تعذّر تشغيل الكود. تحقق من الاتصال بالإنترنت."
    );
  } finally {clearTimeout(timeoutId);}
}


/**
 * Verify a lesson quiz through the preview Worker.
 * The Worker loads the published curriculum and checks the selected answer
 * on the server, so lesson completion does not depend on a Firebase callable.
 */
export async function checkQuizAnswerOnServer({
  language,
  lessonId,
  selectedIndex
}) {
  if (!ALLOWED_LANGUAGES.has(language) || language === "java") {
    throw new Error("لغة المنهج غير مدعومة للتحقق من هذا السؤال.");
  }

  if (
    typeof lessonId !== "string" ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(lessonId) ||
    !Number.isInteger(selectedIndex) ||
    selectedIndex < 0 ||
    selectedIndex > 20
  ) {
    throw new Error("بيانات السؤال أو الاختيار غير صحيحة.");
  }

  try {
    const response = await checkQuizCallable({ language, lessonId, selectedIndex });
    if (!response?.data || response.data.success !== true) {
      throw new Error("لم تصل نتيجة صحيحة من خادم التحقق.");
    }
    return response.data;
  } catch (error) {
    console.error("Lesson quiz verification error:", error);
    if (error instanceof Error && error.message) throw error;
    throw new Error("تعذر الاتصال بخدمة التحقق من السؤال.");
  }
}


/**
 * Verify a Java lesson comprehension answer on the server.
 * The server checks the selected option after the coding challenge is verified.
 */
export async function verifyJavaQuizAnswer(chapter, lesson, selectedIndex) {
  if (!Number.isInteger(chapter) || chapter < 0 || chapter >= 8 ||
      !Number.isInteger(lesson) || lesson < 0 || lesson >= 2 ||
      !Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex > 2) {
    throw new Error("بيانات سؤال Java غير صالحة.");
  }

  try {
    const response = await verifyJavaQuizCallable({ chapter, lesson, selectedIndex });
    if (response?.data?.success !== true) {
      throw new Error("لم تصل نتيجة صحيحة من خادم التحقق.");
    }
    return response.data;
  } catch (error) {
    console.error("Java quiz verification failed:", error);
    const code = String(error?.code || "").replace(/^functions\//, "");
    if (code === "failed-precondition") {
      throw new Error(error?.message || "اجتز تحدي الكود أولًا.");
    }
    if (code === "unavailable" || code === "deadline-exceeded") {
      const mappedError = new Error(
        code === "deadline-exceeded"
          ? "استغرق التحقق من سؤال Java وقتًا طويلًا. حاول مرة أخرى."
          : "خدمة التحقق من سؤال Java غير متاحة حاليًا."
      );
      mappedError.code = error?.code;
      throw mappedError;
    }
    throw error instanceof Error && error.message
      ? error
      : new Error("تعذر التحقق من إجابة Java.");
  }
}


/**
 * Verify a Java coding challenge on the server.
 * The server checks required code, executes it, and compares the expected output.
 */
export async function verifyJavaChallenge(chapter, lesson, code) {
  if (!Number.isInteger(chapter) || chapter < 0 || chapter >= 8) {
    throw new Error("رقم فصل Java غير صالح.");
  }

  if (!Number.isInteger(lesson) || lesson < 0 || lesson >= 2) {
    throw new Error("رقم درس Java غير صالح.");
  }

  if (typeof code !== "string" || !code.trim() || code.length > 50000) {
    throw new Error("اكتب كود Java صالحًا قبل التحقق.");
  }

  try {
    const response = await verifyJavaCallable({ chapter, lesson, code });

    if (!response?.data) {
      throw new Error("لم تصل نتيجة التحقق من خادم Java.");
    }

    return response.data;
  } catch (error) {
    console.error("Java challenge verification failed:", error);

    const code = String(error?.code || "").replace(/^functions\//, "");
    if (code === "unauthenticated") {
      throw new Error("سجّل الدخول أولًا للتحقق من تحديات Java.");
    }
    if (code === "unavailable") {
      const mappedError = new Error("خدمة التحقق من Java غير متاحة حاليًا.");
      mappedError.code = error?.code;
      throw mappedError;
    }
    if (code === "deadline-exceeded") {
      const mappedError = new Error("استغرق التحقق وقتًا طويلًا. حاول مرة أخرى.");
      mappedError.code = error?.code;
      throw mappedError;
    }

    throw error instanceof Error && error.message
      ? error
      : new Error("تعذر التحقق من تحدي Java.");
  }
}
