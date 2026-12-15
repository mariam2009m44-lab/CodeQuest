// Public feedback from the contact page. No account, no cookie, no third party.
// One message is validated, stored in KV for twelve months, and — when the mail
// path is on — announced once to the platform's own admin address.

export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 1200;
export const NAME_MAX = 60;
export const CONTACT_MAX = 120;
export const PAGE_MAX = 120;
export const KINDS = ["problem", "suggestion", "other"];

// A person can send five a day from one address; the mail notice has its own cap.
export const PER_ADDRESS_DAILY = 5;
export const EMAIL_DAILY_CAP = 50;
export const KEEP_SECONDS = 60 * 60 * 24 * 365; // twelve months, as published

export function cleanText(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

// The shape a submission must have. Nothing is stored before this passes.
export function validateFeedback(body) {
  const b = body && typeof body === "object" ? body : {};
  if (b.website) return { ok: false, reason: "spam" }; // honeypot: a person never fills a hidden field
  if (!KINDS.includes(b.kind)) return { ok: false, reason: "kind" };
  const rating = Number(b.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) return { ok: false, reason: "rating" };
  const message = cleanText(b.message, MESSAGE_MAX);
  if (message.length < MESSAGE_MIN) return { ok: false, reason: "message" };
  const elapsed = Number(b.elapsedMs);
  if (Number.isFinite(elapsed) && elapsed >= 0 && elapsed < 3000) return { ok: false, reason: "too_fast" };
  return {
    ok: true,
    value: {
      kind: b.kind,
      rating,
      message,
      name: cleanText(b.name, NAME_MAX),
      contact: cleanText(b.contact, CONTACT_MAX),
      page: cleanText(b.page, PAGE_MAX),
      lang: b.lang === "en" ? "en" : "ar"
    }
  };
}

const day = (now) => new Date(now).toISOString().slice(0, 10);

export function feedbackKey(now = Date.now(), rand = Math.random()) {
  return "fb:" + day(now) + ":" + Math.floor(rand * 1e9).toString(36);
}

async function mailFeedback(env, doc, fetchImpl) {
  try {
    if (env.FEEDBACK_EMAIL !== "on") return { sent: false, reason: "off" };
    if (!env.RESEND_API_KEY || !env.ADMIN_NOTICE_EMAIL) return { sent: false, reason: "missing_secret" };
    const capKey = "fb:cap:" + day(Date.now());
    const used = Number(await env.QUIZ_ANSWERS.get(capKey)) || 0;
    if (used >= EMAIL_DAILY_CAP) return { sent: false, reason: "cap" };
    await env.QUIZ_ANSWERS.put(capKey, String(used + 1), { expirationTtl: 60 * 60 * 36 });
    const kindLine = doc.kind === "problem" ? "مشكلة" : doc.kind === "suggestion" ? "اقتراح" : "أخرى";
    const lines = [
      "وصلت ملاحظة جديدة من صفحة التواصل.",
      "النوع: " + kindLine,
      "التقييم من ١٠: " + doc.rating,
      "",
      doc.message,
      ""
    ];
    if (doc.name) lines.push("الاسم: " + doc.name);
    if (doc.contact) lines.push("وسيلة التواصل: " + doc.contact);
    if (doc.page) lines.push("الصفحة: " + doc.page);
    lines.push("الوقت: " + doc.createdAt);
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + env.RESEND_API_KEY },
      body: JSON.stringify({
        from: "CodeQuest <onboarding@resend.dev>",
        to: [env.ADMIN_NOTICE_EMAIL],
        subject: "CodeQuest: ملاحظة جديدة (" + doc.rating + "/10)",
        text: lines.join("\n")
      })
    });
    return { sent: !!(res && res.ok), reason: res && res.ok ? "sent" : "http_" + (res ? res.status : "?") };
  } catch {
    return { sent: false, reason: "error" };
  }
}

// The rate limit counts without keeping the address: a short fingerprint of the
// address and the day, 64 bits of SHA-256, kept 36 hours and then gone.
export async function addressKey(ip, dayStamp) {
  const bytes = new TextEncoder().encode(cleanText(String(ip || "unknown"), 64) + "|" + dayStamp);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest)).slice(0, 8)
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  return "fb:ip:" + hex + ":" + dayStamp;
}

// Rate limit first, then store, then nudge. A mail failure never loses the message.
export async function storeFeedback(env, value, { now = Date.now(), ip = "", fetchImpl = fetch } = {}) {
  const kv = env && env.QUIZ_ANSWERS;
  if (!kv) return { stored: false, reason: "no_store" };
  const ipKey = await addressKey(ip, day(now));
  const used = Number(await kv.get(ipKey)) || 0;
  if (used >= PER_ADDRESS_DAILY) return { stored: false, reason: "rate" };
  await kv.put(ipKey, String(used + 1), { expirationTtl: 60 * 60 * 36 });
  const id = feedbackKey(now);
  const doc = Object.assign({}, value, { createdAt: new Date(now).toISOString(), status: "new" });
  await kv.put(id, JSON.stringify(doc), { expirationTtl: KEEP_SECONDS });
  const mailed = await mailFeedback(env, doc, fetchImpl);
  return { stored: true, id, mailed };
}

// How many messages arrived today. Count only: never content, never an address.
export async function countToday(env, now = Date.now()) {
  try {
    if (!env || !env.QUIZ_ANSWERS || typeof env.QUIZ_ANSWERS.list !== "function") return null;
    const prefix = "fb:" + day(now) + ":";
    let cursor;
    let total = 0;
    for (let page = 0; page < 10; page++) {
      const res = await env.QUIZ_ANSWERS.list({ prefix, cursor });
      total += (res.keys || []).length;
      if (res.list_complete) break;
      cursor = res.cursor;
      if (!cursor) break;
    }
    return total;
  } catch {
    return null;
  }
}

// A submission the site refused. Count only, never the content and never the address:
// it is how the owner sees "the form is rejecting people" without reading anything private.
export const REJECT_KEEP_DAYS = 14;
export const REJECT_DAILY_CAP = 200;
export async function noteRejected(env, reason, now = Date.now()) {
  try {
    const kv = env && env.QUIZ_ANSWERS;
    if (!kv || typeof kv.put !== "function" || reason === "spam") return; // the honeypot is a bot, not a person
    const key = "fbrej:" + day(now);
    const used = Number(await kv.get(key)) || 0;
    if (used >= REJECT_DAILY_CAP) return;
    await kv.put(key, String(used + 1), { expirationTtl: 60 * 60 * 24 * REJECT_KEEP_DAYS });
  } catch {}
}
export async function countRejected(env, now = Date.now()) {
  try {
    const kv = env && env.QUIZ_ANSWERS;
    if (!kv || typeof kv.get !== "function") return 0;
    return Number(await kv.get("fbrej:" + day(now))) || 0;
  } catch { return 0; }
}
