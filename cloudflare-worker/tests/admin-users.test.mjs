import test from "node:test";
import assert from "node:assert/strict";
import { boot, ORIGIN, SVC } from "./helpers-boot.mjs";

// Seed the academy directory the same way a registration would leave it.
function seedDirectory(w, rows) {
  // Touching the instance creates its store in the harness.
  w.env.STUDENT_PROGRESS.get(w.env.STUDENT_PROGRESS.idFromName(SVC.academy));
  const store = w.stores.get(SVC.academy);
  const idx = {};
  for (const r of rows) {
    store.m.set("stu:" + r.uid, { displayName: r.displayName || "", email: r.email || "", createdAt: r.createdAt || 1765000000000, status: "active" });
    idx[r.uid] = { t: r.createdAt || 1765000000000, e: r.email || "", s: "active" };
  }
  store.m.set("stuidx", idx);
}
const log = (w, token, kind, page) => w.call("/api/activity/log", { token, body: { kind, page } });

test("admin users: signed-out is 401, a learner is 403, and neither gets a learner list", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  seedDirectory(w, [{ uid: "uidB", displayName: "سارة", email: "sara@example.test" }]);
  await log(w, "tokB", "signin");
  const anon = await w.call("/api/academy/admin/users", { body: {} });
  assert.equal(anon.status, 401, JSON.stringify(anon.data));
  assert.equal(JSON.stringify(anon.data).includes("sara@example.test"), false, "no directory data for a signed-out caller");
  const learner = await w.call("/api/academy/admin/users", { token: "tokB", body: {} });
  assert.equal(learner.status, 403, JSON.stringify(learner.data));
  assert.equal(JSON.stringify(learner.data).includes("sara@example.test"), false);
  const learnerDetail = await w.call("/api/academy/admin/user", { token: "tokB", body: { uid: "uidB" } });
  assert.equal(learnerDetail.status, 403);
  assert.equal(JSON.stringify(learnerDetail.data).includes("signin"), false, "a learner cannot read a timeline");
});

test("admin users: the owner sees every learner with what they last did, newest first, no date filter", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  seedDirectory(w, [
    { uid: "uidB", displayName: "سارة", email: "sara@example.test", createdAt: 1765000000000 },
    { uid: "uidU", displayName: "يوسف", email: "youssef@example.test", createdAt: 1766000000000 }
  ]);
  await log(w, "tokB", "signin");
  await log(w, "tokB", "page", "dashboard");
  await log(w, "tokU", "signin");
  const r = await w.call("/api/academy/admin/users", { token: "tokA", body: {} });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.items.length, 2);
  const byName = Object.fromEntries(r.data.items.map(i => [i.displayName, i]));
  assert.equal(byName["سارة"].email, "sara@example.test");
  assert.equal(byName["سارة"].lastKind, "page");
  assert.equal(byName["سارة"].lastPage, "dashboard");
  assert.ok(byName["سارة"].lastSigninAt > 0, "the newest sign-in is reported");
  assert.ok(r.data.items[0].lastAt >= r.data.items[1].lastAt, "newest activity first");
  assert.ok(byName["سارة"].lastAt > 0 && byName["يوسف"].lastAt > 0, "both learners carry their newest event");
  assert.equal(r.data.keptDays, 30, "the retention window is reported to the console");
});

test("admin user: one learner's record carries the wallet, the counts and the newest events", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  seedDirectory(w, [{ uid: "uidB", displayName: "سارة", email: "sara@example.test" }]);
  await log(w, "tokB", "signin");
  await log(w, "tokB", "page", "settings");
  await log(w, "tokB", "game", "memory");
  const r = await w.call("/api/academy/admin/user", { token: "tokA", body: { uid: "uidB", limit: 10 } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.uid, "uidB");
  assert.ok(Array.isArray(r.data.recent));
  assert.equal(r.data.recent[0].kind, "game", "newest first");
  assert.equal(r.data.recent[1].page, "settings");
  assert.ok(r.data.wallet && Number.isFinite(r.data.wallet.xp), "the wallet comes with the record");
  assert.equal(typeof r.data.lessonsDone, "number");
  assert.equal(typeof r.data.examsPassed, "number");
});

test("admin user: a missing uid is refused, and a learner with no activity still lists with zeros", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  seedDirectory(w, [{ uid: "uidV", displayName: "بلا نشاط", email: "quiet@example.test" }]);
  const bad = await w.call("/api/academy/admin/user", { token: "tokA", body: {} });
  assert.equal(bad.status, 400);
  const r = await w.call("/api/academy/admin/users", { token: "tokA", body: {} });
  assert.equal(r.status, 200);
  assert.equal(r.data.items.length, 1);
  assert.equal(r.data.items[0].lastAt, 0);
  assert.equal(r.data.items[0].events, 0);
});
