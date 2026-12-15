import test from "node:test";
import assert from "node:assert/strict";
import { boot, SVC } from "./helpers-boot.mjs";

// A KV stand-in that honours prefix and limit the way the real binding does.
const kv = (seed = {}) => {
  const m = new Map(Object.entries(seed));
  return {
    m,
    get: async (k) => (m.has(k) ? m.get(k) : null),
    put: async (k, v) => { m.set(k, v); },
    delete: async (k) => { m.delete(k); },
    list: async ({ prefix = "", limit = 1000 } = {}) => {
      const all = [...m.keys()].filter(k => k.startsWith(prefix)).sort();
      const slice = all.slice(0, limit);
      return { keys: slice.map(name => ({ name })), list_complete: slice.length === all.length };
    }
  };
};
const today = () => new Date().toISOString().slice(0, 10);
const note = (o = {}) => JSON.stringify({ kind: "suggestion", rating: 8, message: "الدروس واضحة، أتمنى تمارين أكثر في نهاية كل درس.", name: "", contact: "", page: "/contact.html", lang: "ar", createdAt: new Date().toISOString(), status: "new", ...o });

function seedDirectory(w, rows) {
  w.env.STUDENT_PROGRESS.get(w.env.STUDENT_PROGRESS.idFromName(SVC.academy));
  const store = w.stores.get(SVC.academy);
  const idx = {};
  for (const r of rows) {
    store.m.set("stu:" + r.uid, { displayName: r.displayName || "", email: r.email || "", createdAt: r.createdAt || Date.now(), status: "active" });
    idx[r.uid] = { t: r.createdAt || Date.now(), e: r.email || "", s: "active" };
  }
  store.m.set("stuidx", idx);
}
const log = (w, token, kind, page) => w.call("/api/activity/log", { token, body: { kind, page } });

test("admin overview: signed-out is 401, a learner is 403, and neither gets learner data", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  w.env.QUIZ_ANSWERS = kv({ ["fb:" + today() + ":a"]: note() });
  seedDirectory(w, [{ uid: "uidB", displayName: "سارة", email: "sara@example.test" }]);
  await log(w, "tokB", "signin");
  const anon = await w.call("/api/academy/admin/overview", { body: {} });
  assert.equal(anon.status, 401, JSON.stringify(anon.data));
  assert.equal(JSON.stringify(anon.data).includes("sara@example.test"), false, "no learner data for a signed-out caller");
  const learner = await w.call("/api/academy/admin/overview", { token: "tokB", body: {} });
  assert.equal(learner.status, 403, JSON.stringify(learner.data));
  assert.equal(JSON.stringify(learner.data).includes("الدروس واضحة"), false, "no note content for a learner");
});

test("admin overview: the owner sees who is active now, who signed in today, and the newest first", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  w.env.QUIZ_ANSWERS = kv();
  seedDirectory(w, [
    { uid: "uidB", displayName: "سارة", email: "sara@example.test", createdAt: Date.now() - 3 * 86400000 },
    { uid: "uidU", displayName: "يوسف", email: "youssef@example.test", createdAt: Date.now() - 40 * 86400000 }
  ]);
  await log(w, "tokB", "signin");
  await log(w, "tokB", "lesson_done", "lecture");
  await log(w, "tokU", "signin");
  // The progress record a finished lesson actually leaves, so the overview has a real lesson to list.
  const st = w.stores.get("uidB").m.get("state") || {};
  st.lessons = { "py-1-1": { recordedAt: Date.now() } };
  st.exams = { "python-1": { percent: 90, passed: true, at: Date.now() } };
  w.stores.get("uidB").m.set("state", st);
  const r = await w.call("/api/academy/admin/overview", { token: "tokA", body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.success, true);
  assert.equal(r.data.counts.students, 2);
  assert.ok(r.data.counts.activeNow >= 2, "both learners just moved");
  assert.ok(r.data.counts.signinsToday >= 2, "both signed in today");
  assert.equal(r.data.newestLearners[0].name, "سارة", "the newest account comes first");
  assert.equal(r.data.activeNow[0].name, "يوسف", "the most recent activity comes first");
  assert.ok(Array.isArray(r.data.newestLessons));
  assert.equal(r.data.newestLessons[0].id, "py-1-1", "the lesson record is listed with the learner");
  assert.ok(Array.isArray(r.data.alerts));
});

test("admin overview: a quiet account is called out, and empty lists stay empty instead of blank", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  w.env.QUIZ_ANSWERS = kv();
  seedDirectory(w, [{ uid: "uidV", displayName: "بلا نشاط", email: "quiet@example.test" }]);
  const r = await w.call("/api/academy/admin/overview", { token: "tokA", body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.counts.activeNow, 0);
  assert.equal(r.data.counts.signinsToday, 0);
  assert.deepEqual(r.data.activeNow, []);
  assert.deepEqual(r.data.newestLessons, []);
  assert.deepEqual(r.data.newestQuizPasses, []);
  assert.equal(r.data.staleTotal, 1, "an account with no activity at all is listed as quiet");
  assert.ok(r.data.alerts.some(a => a.kind === "stale"), "and it is raised as something to look at");
});

test("admin overview: a new note is new until the owner opens the reader, then it is not", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  w.env.QUIZ_ANSWERS = kv({ ["fb:" + today() + ":a"]: note() });
  seedDirectory(w, []);
  const before = await w.call("/api/academy/admin/overview", { token: "tokA", body: {} });
  assert.equal(before.status, 200, JSON.stringify(before.data));
  assert.equal(before.data.feedback.newCount, 1);
  assert.equal(before.data.feedback.items[0].isNew, true);
  const seen = await w.call("/api/academy/admin/feedback-seen", { token: "tokA", body: {} });
  assert.equal(seen.status, 200, JSON.stringify(seen.data));
  assert.ok(seen.data.seenAt > 0);
  const after = await w.call("/api/academy/admin/overview", { token: "tokA", body: {} });
  assert.equal(after.data.feedback.newCount, 0, "the note is no longer new once it has been looked at");
  assert.equal(after.data.feedback.items[0].isNew, false);
  assert.equal(after.data.feedback.items[0].message.length > 0, true, "and it is still readable");
});

test("admin overview: a failed mail notice and a refused form are both raised as attention", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  const store = kv({ "notice:last": JSON.stringify({ at: new Date().toISOString(), kind: "test", reason: "http_403", status: 403 }), ["fbrej:" + today()]: "3" });
  w.env.QUIZ_ANSWERS = store;
  seedDirectory(w, []);
  const r = await w.call("/api/academy/admin/overview", { token: "tokA", body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(r.data.alerts.some(a => a.kind === "mail"), "a refused notice is reported");
  assert.ok(r.data.alerts.some(a => a.kind === "form" && a.text.includes("3")), "refused submissions are counted");
});
