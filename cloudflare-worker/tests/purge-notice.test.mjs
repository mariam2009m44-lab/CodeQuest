// Owner-only record purge and the owner-only test notice, on the free Worker path.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers-boot.mjs";
const app = { fullName: "سارة أحمد", specialties: ["python"], bio: "مدرسة برمجة للأطفال لديها خبرة سنتين في التدريس.", portfolioUrl: "https://example.com/p" };
const student = { ageBand: "18+", grade: "الصف الثالث الثانوي", skillLevel: "beginner", interests: ["python"], learningGoals: "أتعلم بايثون", learningNeeds: "شرح خطوة بخطوة", preferredSchedule: "مساءً" };
const kv = () => { const m = new Map(); return { get: async k => (m.has(k) ? m.get(k) : null), put: async (k, v) => { m.set(k, v); }, delete: async k => { m.delete(k); }, _m: m }; };
const on = (opts) => { const w = boot(opts); w.env.ACADEMY_APPLICATIONS = "on"; w.env.ACADEMY_ADMIN_UIDS = "uidE"; return w; };
const academyStore = w => [...w.adirs.values()].find(x => x.m.has("dir")) || [...w.adirs.values()][0];

test("purge: owner only; removes the application, the student record and its index entry, and records the deletion", async () => {
  const w = on();
  assert.equal((await w.call("/api/academy/instructor-application", { token: "tokA", body: app })).status, 200);
  assert.equal((await w.call("/api/academy/student-profile", { token: "tokA", body: student })).status, 200);
  const store = academyStore(w);
  assert.ok(store.m.get("stu:uidA"), "student record stored");
  for (const t of ["tokA", "tokV"]) assert.equal((await w.call("/api/academy/admin/purge", { token: t, body: { target: "uidA" } })).status, 403, t);
  const r = await w.call("/api/academy/admin/purge", { token: "tokE", body: { target: "uidA" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual([...r.data.removed].sort(), ["application", "student", "student_index"]);
  assert.equal(store.m.get("stu:uidA"), undefined);
  assert.equal((store.m.get("dir") || { apps: {} }).apps.uidA, undefined);
  assert.equal((await w.call("/api/academy/my-status", { token: "tokA", body: {} })).data.exists, false);
  assert.ok((store.m.get("audit") || []).some(a => a.action === "record_purged" && a.targetId === "uidA"));
  assert.equal((await w.call("/api/academy/admin/purge", { token: "tokE", body: { target: "" } })).status, 400);
  assert.deepEqual((await w.call("/api/academy/admin/purge", { token: "tokE", body: { target: "nobody" } })).data.removed, []);
});

test("notice-test: owner only; sends one test mail through the same path and stores no application or student", async () => {
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: init && init.body }); return { ok: true, status: 200 }; };
  const w = on();
  w.env.ACADEMY_EMAIL_NOTICE = "on"; w.env.RESEND_API_KEY = "k"; w.env.ADMIN_NOTICE_EMAIL = "owner@example.test"; w.env.QUIZ_ANSWERS = kv();
  assert.equal((await w.call("/api/academy/admin/notice-test", { token: "tokA", body: {} })).status, 403);
  const r = await w.call("/api/academy/admin/notice-test", { token: "tokE", body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.sent, true);
  assert.equal(r.data.reason, "sent");
  assert.equal(sent.length, 1);
  assert.match(sent[0].url, /api\.resend\.com\/emails$/);
  const payload = JSON.parse(sent[0].body);
  assert.deepEqual(payload.to, ["owner@example.test"]);
  assert.match(payload.subject, /تجربة/);
  assert.equal(r.data.lastNotice && r.data.lastNotice.reason, "sent");
  const store = academyStore(w);
  assert.equal(Object.keys((store.m.get("dir") || { apps: {} }).apps || {}).length, 0, "no application stored");
  assert.equal(store.m.get("stu:uidE"), undefined, "no student stored");
  globalThis.fetch = realFetch;
});

test("notice-test: a refused provider reports the code and stores nothing", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false, status: 403 });
  const w = on();
  w.env.ACADEMY_EMAIL_NOTICE = "on"; w.env.RESEND_API_KEY = "k"; w.env.ADMIN_NOTICE_EMAIL = "owner@example.test"; w.env.QUIZ_ANSWERS = kv();
  const r = await w.call("/api/academy/admin/notice-test", { token: "tokE", body: {} });
  assert.equal(r.status, 200);
  assert.equal(r.data.sent, false);
  assert.equal(r.data.reason, "http_403");
  globalThis.fetch = realFetch;
});
