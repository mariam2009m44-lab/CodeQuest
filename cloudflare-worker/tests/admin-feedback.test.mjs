import test from "node:test";
import assert from "node:assert/strict";
import { boot, ORIGIN } from "./helpers-boot.mjs";

// A KV stand-in that honours prefix, limit and cursor the way the real binding does.
const kv = (seed = {}) => {
  const m = new Map(Object.entries(seed));
  return {
    m,
    get: async (k) => (m.has(k) ? m.get(k) : null),
    put: async (k, v) => { m.set(k, v); },
    delete: async (k) => { m.delete(k); },
    list: async ({ prefix = "", limit = 1000, cursor } = {}) => {
      const all = [...m.keys()].filter(k => k.startsWith(prefix)).sort();
      const start = cursor ? all.indexOf(cursor) : 0;
      const slice = all.slice(start, start + limit);
      const more = start + limit < all.length;
      return { keys: slice.map(name => ({ name })), list_complete: !more, cursor: more ? all[start + limit] : undefined };
    }
  };
};
const note = (o = {}) => JSON.stringify({ kind: "suggestion", rating: 8, message: "الدروس واضحة، أتمنى تمارين أكثر في نهاية كل درس.", name: "", contact: "", page: "/contact.html", lang: "ar", createdAt: "2026-12-15T02:30:00.000Z", status: "new", ...o });

test("admin feedback: a caller with no token gets 401, a learner gets 403, and neither sees a note", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  const seed = { "fb:2026-12-15:abc": note() };
  w.env.QUIZ_ANSWERS = kv(seed);
  const call = w.call;
  const anon = await call("/api/academy/admin/feedback", { body: {} });
  assert.equal(anon.status, 401, JSON.stringify(anon.data));
  assert.equal(anon.data.success, false);
  assert.equal(JSON.stringify(anon.data).includes("الدروس واضحة"), false, "no note content leaks to a signed-out caller");
  const learner = await call("/api/academy/admin/feedback", { token: "tokB", body: {} });
  assert.equal(learner.status, 403, JSON.stringify(learner.data));
  assert.equal(JSON.stringify(learner.data).includes("الدروس واضحة"), false, "no note content leaks to a learner");
  // the same caller can read nothing even when asking for a specific day
  const learnerDay = await call("/api/academy/admin/feedback", { token: "tokB", body: { date: "2026-12-15" } });
  assert.equal(learnerDay.status, 403);
});

test("admin feedback: fields, ordering, the previous day and paging", async () => {
  const seed = {
    "fb:2026-12-15:aaa": note({ createdAt: "2026-12-15T01:00:00.000Z", rating: 4, kind: "problem", message: "الخريطة بطيئة على الموبايل عندي.", name: "سارة", contact: "sara@example.test" }),
    "fb:2026-12-15:bbb": note({ createdAt: "2026-12-15T03:10:00.000Z", rating: 9, message: "أحببت تمرين المشروع في آخر الوحدة." }),
    "fb:2026-12-14:ccc": note({ createdAt: "2026-12-14T20:00:00.000Z", message: "ملاحظة من يوم أقدم." })
  };
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  w.env.QUIZ_ANSWERS = kv(seed);
  const r = await w.call("/api/academy/admin/feedback", { token: "tokA", body: { date: "2026-12-15" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.date, "2026-12-15");
  assert.equal(r.data.items.length, 2);
  assert.equal(r.data.items[0].rating, 9, "newest first");
  assert.equal(r.data.items[1].name, "سارة");
  assert.equal(r.data.items[1].contact, "sara@example.test");
  assert.equal(r.data.items[1].kind, "problem");
  assert.equal(r.data.items[1].page, "/contact.html");
  assert.equal(r.data.items[1].status, "new");
  assert.equal(r.data.previousDate, "2026-12-14", "the card can page back to the day that has notes");

  const older = await w.call("/api/academy/admin/feedback", { token: "tokA", body: { date: "2026-12-14" } });
  assert.equal(older.data.items.length, 1);
  assert.equal(older.data.previousDate, "", "nothing older within the look-back window");

  const paged = await w.call("/api/academy/admin/feedback", { token: "tokA", body: { date: "2026-12-15", limit: 1 } });
  assert.equal(paged.data.items.length, 1);
  assert.ok(paged.data.cursor, "a second page is offered");
  const next = await w.call("/api/academy/admin/feedback", { token: "tokA", body: { date: "2026-12-15", limit: 1, cursor: paged.data.cursor } });
  assert.equal(next.data.items.length, 1);
  assert.notEqual(next.data.items[0].id, paged.data.items[0].id);
});

test("admin feedback: a future date is clamped to today, and a store without list answers 503", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  w.env.QUIZ_ANSWERS = kv({ "fb:2026-12-15:aaa": note() });
  const future = await w.call("/api/academy/admin/feedback", { token: "tokA", body: { date: "2099-01-01" } });
  assert.equal(future.status, 200);
  assert.equal(future.data.date, future.data.today);
  const broken = boot();
  broken.env.ACADEMY_ADMIN_UIDS = "uidA";
  broken.env.QUIZ_ANSWERS = { get: async () => null };
  const r = await broken.call("/api/academy/admin/feedback", { token: "tokA", body: {} });
  assert.equal(r.status, 503);
  assert.equal(r.data.message, "feedback_unavailable");
});

test("admin feedback: the public form itself is unchanged - still open, still refusing a short message", async () => {
  const w = boot();
  w.env.ACADEMY_ADMIN_UIDS = "uidA";
  w.env.QUIZ_ANSWERS = kv();
  const ok = await w.call("/api/feedback", { body: { kind: "problem", rating: 7, message: "رسالة طويلة بما يكفي للاختبار هنا.", elapsedMs: 5000 } });
  assert.equal(ok.status, 200, JSON.stringify(ok.data));
  assert.equal(ok.data.success, true);
  const short = await w.call("/api/feedback", { body: { kind: "problem", rating: 7, message: "قصير" } });
  assert.equal(short.status, 400);
  assert.equal(short.data.message, "message");
});
