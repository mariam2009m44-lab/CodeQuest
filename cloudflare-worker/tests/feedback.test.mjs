import test from "node:test";
import assert from "node:assert/strict";
import { validateFeedback, storeFeedback, countToday, addressKey, MESSAGE_MAX, PER_ADDRESS_DAILY, EMAIL_DAILY_CAP, KEEP_SECONDS } from "../feedback-core.js";
import { boot, ORIGIN } from "./helpers-boot.mjs";

const kv = () => {
  const m = new Map();
  const ttls = {};
  return {
    m,
    ttls,
    get: async (k) => (m.has(k) ? m.get(k) : null),
    put: async (k, v, opts) => { m.set(k, v); if (opts && opts.expirationTtl) ttls[k] = opts.expirationTtl; },
    delete: async (k) => { m.delete(k); },
    list: async ({ prefix } = {}) => ({ keys: [...m.keys()].filter((k) => !prefix || k.startsWith(prefix)).map((name) => ({ name })), list_complete: true })
  };
};
const env = (o = {}) => ({ QUIZ_ANSWERS: kv(), FEEDBACK_EMAIL: "on", RESEND_API_KEY: "k", ADMIN_NOTICE_EMAIL: "owner@example.test", ...o });
const good = { kind: "suggestion", rating: 8, message: "الدروس واضحة، أتمنى تمارين أكثر في نهاية كل درس.", elapsedMs: 9000 };
const okMail = async () => ({ ok: true, status: 200 });

test("feedback: a real message passes, and the stored shape carries nothing extra", () => {
  const r = validateFeedback(good);
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(r.value).sort(), ["contact", "kind", "lang", "message", "name", "page", "rating"]);
  assert.equal(r.value.rating, 8);
  assert.equal(r.value.lang, "ar");
});

test("feedback: the rating must be a whole number from 1 to 10", () => {
  for (const rating of [0, 11, 4.5, "eight", null, undefined]) {
    assert.equal(validateFeedback({ ...good, rating }).reason, "rating", "rating " + String(rating));
  }
  for (const rating of [1, 5, 10]) assert.equal(validateFeedback({ ...good, rating }).ok, true);
});

test("feedback: the message must be present, long enough, and never longer than the cap", () => {
  assert.equal(validateFeedback({ ...good, message: "قصير" }).reason, "message");
  assert.equal(validateFeedback({ ...good, message: "      " }).reason, "message");
  const long = validateFeedback({ ...good, message: "ا".repeat(MESSAGE_MAX + 500) });
  assert.equal(long.ok, true);
  assert.equal(long.value.message.length, MESSAGE_MAX);
});

test("feedback: the type is one of three, and a filled honeypot or an instant submit is refused", () => {
  assert.equal(validateFeedback({ ...good, kind: "complaint" }).reason, "kind");
  assert.equal(validateFeedback({ ...good, website: "http://spam.test" }).reason, "spam");
  assert.equal(validateFeedback({ ...good, elapsedMs: 400 }).reason, "too_fast");
  assert.equal(validateFeedback({ ...good, elapsedMs: 3000 }).ok, true);
});

test("feedback: a message is stored for twelve months and the mail is sent once", async () => {
  const e = env();
  let mails = 0;
  const r = await storeFeedback(e, validateFeedback(good).value, { ip: "1.2.3.4", fetchImpl: async (u, o) => { mails++; const body = JSON.parse(o.body); assert.deepEqual(body.to, ["owner@example.test"]); assert.ok(body.text.includes("الدروس واضحة")); assert.equal(body.subject, "CodeQuest: ملاحظة جديدة (8/10)"); return { ok: true, status: 200 }; } });
  assert.equal(r.stored, true);
  assert.equal(r.mailed.sent, true);
  assert.equal(mails, 1);
  const stored = JSON.parse(e.QUIZ_ANSWERS.m.get(r.id));
  assert.equal(stored.status, "new");
  assert.equal(stored.rating, 8);
  assert.equal(e.QUIZ_ANSWERS.ttls[r.id], KEEP_SECONDS);
  const today = new Date().toISOString().slice(0, 10);
  const rateKey = await addressKey("1.2.3.4", today);
  assert.equal(e.QUIZ_ANSWERS.ttls[rateKey], 60 * 60 * 36);
  assert.ok(!rateKey.includes("1.2.3.4"), "the rate-limit key never carries the address itself");
  assert.match(rateKey, /^fb:ip:[0-9a-f]{16}:\d{4}-\d{2}-\d{2}$/, "a short fingerprint and the day");
  assert.equal(await countToday(e), 1);
});

test("feedback: five a day from one address, the sixth is refused and nothing is stored", async () => {
  const e = env();
  for (let i = 0; i < PER_ADDRESS_DAILY; i++) {
    const r = await storeFeedback(e, validateFeedback(good).value, { ip: "9.9.9.9", fetchImpl: okMail });
    assert.equal(r.stored, true, "submission " + (i + 1));
  }
  const blocked = await storeFeedback(e, validateFeedback(good).value, { ip: "9.9.9.9", fetchImpl: okMail });
  assert.equal(blocked.stored, false);
  assert.equal(blocked.reason, "rate");
  assert.equal(await countToday(e), PER_ADDRESS_DAILY);
  // a different address is unaffected
  assert.equal((await storeFeedback(e, validateFeedback(good).value, { ip: "8.8.8.8", fetchImpl: okMail })).stored, true);
});

test("feedback: the mail cap stops the notices but never the storing", async () => {
  const e = env();
  e.QUIZ_ANSWERS.m.set("fb:cap:" + new Date().toISOString().slice(0, 10), String(EMAIL_DAILY_CAP));
  let mails = 0;
  const r = await storeFeedback(e, validateFeedback(good).value, { ip: "5.5.5.5", fetchImpl: async () => { mails++; return { ok: true }; } });
  assert.equal(r.stored, true);
  assert.equal(r.mailed.reason, "cap");
  assert.equal(mails, 0);
});

test("feedback: a mail failure or a missing secret never loses the message", async () => {
  const e = env();
  const bad = await storeFeedback(e, validateFeedback(good).value, { ip: "7.7.7.7", fetchImpl: async () => ({ ok: false, status: 403 }) });
  assert.equal(bad.stored, true);
  assert.equal(bad.mailed.reason, "http_403");
  const thrown = await storeFeedback(e, validateFeedback(good).value, { ip: "7.7.7.7", fetchImpl: async () => { throw new Error("network"); } });
  assert.equal(thrown.stored, true);
  assert.equal(thrown.mailed.reason, "error");
  const off = await storeFeedback(env({ RESEND_API_KEY: undefined }), validateFeedback(good).value, { ip: "7.7.7.7", fetchImpl: okMail });
  assert.equal(off.stored, true);
  assert.equal(off.mailed.reason, "missing_secret");
});

test("feedback: without a store the endpoint refuses instead of pretending", async () => {
  const r = await storeFeedback({}, validateFeedback(good).value, { ip: "1.1.1.1", fetchImpl: okMail });
  assert.equal(r.stored, false);
  assert.equal(r.reason, "no_store");
});

test("feedback: the public route accepts a good message and reports what it stored", async () => {
  const { call, env: e } = boot({ fetchImpl: okMail });
  e.QUIZ_ANSWERS = kv();
  e.FEEDBACK_EMAIL = "on";
  e.RESEND_API_KEY = "k";
  e.ADMIN_NOTICE_EMAIL = "owner@example.test";
  const ok = await call("/api/feedback", { body: good, headers: { "CF-Connecting-IP": "3.3.3.3" } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.success, true);
  assert.match(ok.data.id, /^fb:\d{4}-\d{2}-\d{2}:/);
  const bad = await call("/api/feedback", { body: { ...good, rating: 0 }, headers: { "CF-Connecting-IP": "3.3.3.3" } });
  assert.equal(bad.status, 400);
  assert.equal(bad.data.message, "rating");
  const health = await call("/api/feedback/health", { method: "GET" });
  assert.equal(health.status, 200);
  assert.equal(health.data.store, true);
  assert.equal(health.data.today, 1);
  const wrongOrigin = await call("/api/feedback", { body: good, origin: "https://evil.test" });
  assert.equal(wrongOrigin.status, 403);
});

test("feedback: the health route never reports a message or an address", async () => {
  const { call, env: e } = boot({ fetchImpl: okMail });
  e.QUIZ_ANSWERS = kv();
  const ok = await call("/api/feedback", { body: { ...good, contact: "someone@example.test" }, headers: { "CF-Connecting-IP": "4.4.4.4" } });
  assert.equal(ok.status, 200);
  const health = await call("/api/feedback/health", { method: "GET" });
  const text = JSON.stringify(health.data);
  assert.ok(!text.includes("someone@example.test"));
  assert.ok(!text.includes("الدروس"));
  assert.ok(!text.includes("4.4.4.4"));
  assert.deepEqual(Object.keys(health.data).sort(), ["store", "success", "today"]);
});

test("feedback: nothing stored anywhere contains the visitor's address", async () => {
  const e = env();
  const r = await storeFeedback(e, validateFeedback(good).value, { ip: "203.0.113.77", fetchImpl: okMail });
  assert.equal(r.stored, true);
  for (const [key, value] of e.QUIZ_ANSWERS.m.entries()) {
    assert.ok(!key.includes("203.0.113.77"), "no key carries the address: " + key);
    assert.ok(!String(value).includes("203.0.113.77"), "no value carries the address");
  }
  const again = await storeFeedback(e, validateFeedback(good).value, { ip: "203.0.113.77", fetchImpl: okMail });
  assert.equal(again.stored, true);
  const other = await addressKey("203.0.113.78", new Date().toISOString().slice(0, 10));
  assert.notEqual(other, await addressKey("203.0.113.77", new Date().toISOString().slice(0, 10)));
});
