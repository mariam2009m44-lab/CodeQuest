// Competitions board: admin-only writes, draft-first, public list, matching. Mock Firebase tokens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers-boot.mjs";
import * as C from "../competitions-core.js";
const P = "/api/academy/";
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const good = () => ({ title: "مسابقة تجريبية (بيانات اختبار)", organizer: "جهة اختبار", summary: "وصف قصير.", sourceUrl: "https://example.org/contest", tracks: ["python"], level: "beginner", requires: [{ track: "python", minDone: 10 }], opensAt: day(-2), closesAt: day(20), verifiedAt: day(0) });
async function world() { const w = boot({}); w.env.ACADEMY_APPLICATIONS = "on"; w.env.ACADEMY_ADMIN_UIDS = "uidE"; return { w, c: (p, token, body = {}) => w.call(P + p, { token, body }) }; }
test("validation: https only, dates, tracks, no contact details", () => {
  assert.equal(C.validateContest(good()).ok, true);
  assert.equal(C.validateContest({ ...good(), sourceUrl: "http://x.org" }).ok, false);
  assert.equal(C.validateContest({ ...good(), closesAt: "2026-02-31" }).ok, false);
  assert.equal(C.validateContest({ ...good(), opensAt: day(30) }).ok, false);
  assert.equal(C.validateContest({ ...good(), tracks: ["rust"] }).ok, false);
  assert.equal(C.validateContest({ ...good(), cost: "cheap" }).ok, false);
  assert.equal(C.validateContest({ ...good(), endorsement: "maybe" }).ok, false);
  assert.equal(C.validateContest({ ...good(), level: "all" }).ok, true);
  assert.equal(C.validateContest(good()).value.cost, "unknown", "cost defaults to unknown, never free");
  assert.equal(C.validateContest(good()).value.endorsement, "unconfirmed", "endorsement defaults to unconfirmed");
  assert.equal(C.validateContest({ ...good(), verifiedAt: "" }).ok, false, "verification date required");
  assert.equal(C.validateContest({ ...good(), verifiedAt: day(3) }).ok, false, "future verification date rejected");
  assert.equal(C.validateContest({ ...good(), sourceUrl: "" }).ok, false, "official source required");
  assert.equal(C.validateContest({ ...good(), summary: "تواصل على 01012345678" }).ok, false);
  assert.equal(C.validateContest({ ...good(), prepNote: "a@b.com" }).ok, false);
});
test("phase from dates: soon / open / closed", () => {
  const t = day(0);
  assert.equal(C.phase({ closesAt: day(5), opensAt: day(2) }, t), "soon");
  assert.equal(C.phase({ closesAt: day(5), opensAt: day(-1) }, t), "open");
  assert.equal(C.phase({ closesAt: day(5) }, t), "open");
  assert.equal(C.phase({ closesAt: day(-1) }, t), "closed");
});
test("matching uses completed lessons only and says what is missing", () => {
  const c = { requires: [{ track: "python", minDone: 10 }] };
  assert.deepEqual(C.match(c, { python: 12 }), { ready: true, missing: [] });
  assert.deepEqual(C.match(c, { python: 4 }), { ready: false, missing: [{ track: "python", need: 6 }] });
  assert.equal(C.match({ requires: [] }, {}).ready, true);
});
test("only the exact admin writes; drafts are hidden until approved; closed entries expire after 30 days", async () => {
  const { c } = await world();
  assert.equal((await c("admin/competitions/save", "tokA", good())).status, 403);
  assert.equal((await c("admin/competitions", "tokA")).status, 403);
  const s = await c("admin/competitions/save", "tokE", good()); assert.equal(s.status, 200);
  assert.equal((await c("competitions/list", "tokA")).data.items.length, 0, "draft hidden");
  assert.equal((await c("admin/competitions/review", "tokA", { id: s.data.id, decision: "approve" })).status, 403);
  assert.equal((await c("admin/competitions/review", "tokE", { id: s.data.id, decision: "approve" })).status, 200);
  const l = (await c("competitions/list", "tokA")).data.items; assert.equal(l.length, 1); assert.equal(l[0].phase, "open"); assert.equal(l[0].status, undefined);
  const old = await c("admin/competitions/save", "tokE", { ...good(), title: "قديمة", opensAt: "", closesAt: day(-40) });
  await c("admin/competitions/review", "tokE", { id: old.data.id, decision: "approve" });
  assert.equal((await c("competitions/list", "tokA")).data.items.length, 1, "expired entry hidden");
  await c("admin/competitions/review", "tokE", { id: s.data.id, decision: "archive" });
  assert.equal((await c("competitions/list", "tokA")).data.items.length, 0);
  assert.equal((await c("admin/competitions/review", "tokE", { id: s.data.id, decision: "bogus" })).status, 400);
  assert.equal((await c("admin/competitions/review", "tokE", { id: "nope", decision: "approve" })).status, 404);
});
test("edit keeps status; sources are admin-only https, listed and deletable", async () => {
  const { c } = await world();
  const s = await c("admin/competitions/save", "tokE", good());
  await c("admin/competitions/review", "tokE", { id: s.data.id, decision: "approve" });
  await c("admin/competitions/save", "tokE", { ...good(), id: s.data.id, title: "عنوان معدّل" });
  const a = (await c("admin/competitions", "tokE")).data.items; assert.equal(a.length, 1); assert.equal(a[0].status, "approved"); assert.equal(a[0].title, "عنوان معدّل");
  assert.equal((await c("admin/competitions/source", "tokA", { name: "x", url: "https://example.org" })).status, 403);
  assert.equal((await c("admin/competitions/source", "tokE", { name: "x", url: "http://example.org" })).status, 400);
  const r = await c("admin/competitions/source", "tokE", { name: "مصدر اختبار", url: "https://example.org/list" }); assert.equal(r.status, 200);
  assert.equal((await c("admin/competitions", "tokE")).data.sources.length, 1);
  assert.equal((await c("admin/competitions/source-delete", "tokE", { id: r.data.id })).status, 200);
  assert.equal((await c("admin/competitions", "tokE")).data.sources.length, 0);
});
test("verified seed file: every entry validates (official https source, verified date, valid dates)", async () => {
  const { readFileSync } = await import("node:fs");
  const seed = JSON.parse(readFileSync(new URL("../../data/competitions-verified.json", import.meta.url), "utf8"));
  assert.ok(seed.items.length >= 1);
  for (const it of seed.items) { const v = C.validateContest(it); assert.equal(v.ok, true, it.title + " " + v.reason); assert.ok(it.sourceUrl.startsWith("https://")); }
});
test("Codeforces feed: ICPC only, drafts only, dates from the API, expired not taken, approval kept", () => {
  const now = Date.parse("2026-11-30T20:00:00Z");
  const api = { status: "OK", result: [
    { id: 2291, name: "ICPC 2026 Online Challenge 2 powered by Huawei", phase: "BEFORE", startTimeSeconds: 1796727600, durationSeconds: 1209600 },
    { id: 2293, name: "Educational Codeforces Round 197", phase: "BEFORE", startTimeSeconds: 1797258900, durationSeconds: 7200 },
    { id: 1, name: "ICPC old", phase: "FINISHED", startTimeSeconds: 1, durationSeconds: 7200 },
    { id: 2, name: "ICPC bad", phase: "BEFORE", startTimeSeconds: 1797258900, durationSeconds: 0 }
  ] };
  const items = C.draftsFromCodeforces(api, now);
  assert.equal(items.length, 1);
  assert.equal(items[0].value.opensAt, "2026-12-08");
  assert.equal(items[0].value.closesAt, "2026-12-22", "14 days, ends 22 Dec");
  assert.equal(items[0].value.cost, "unknown"); assert.equal(items[0].value.endorsement, "unconfirmed");
  assert.equal(C.draftsFromCodeforces({ status: "FAILED" }, now).length, 0);
  const store = {};
  assert.deepEqual(C.syncDrafts(store, items, 5), { added: 1, updated: 0 });
  assert.equal(store["cf-2291"].status, "draft");
  assert.equal(C.listPublic(store, "2026-12-10").length, 0, "drafts never reach learners");
  store["cf-2291"].status = "approved";
  items[0].value.closesAt = "2026-12-23";
  assert.deepEqual(C.syncDrafts(store, items, 6), { added: 0, updated: 1 });
  assert.equal(store["cf-2291"].status, "approved", "sync never changes status");
  assert.equal(C.listPublic(store, "2026-12-10")[0].phase, "open");
  assert.equal(C.listPublic(store, "2026-12-24")[0].phase, "closed", "closes by date");
  assert.equal(C.listPublic(store, "2027-02-01").length, 0, "dropped 30 days after closing");
});
test("contest detail fields are validated and returned; missing stay empty", () => {
  const v = C.validateContest({ ...good(), edition: "الدورة السادسة", rules: "شروط", eligibility: "طلاب", registration: "من الموقع", prizes: "غير مذكور" });
  assert.equal(v.ok, true); assert.equal(v.value.edition, "الدورة السادسة");
  assert.equal(C.validateContest({ ...good(), rules: "اتصل 01012345678" }).ok, false, "no phone numbers in details");
  const st = { a: { ...v.value, id: "a", status: "approved" } };
  assert.equal(C.listPublic(st, C.listPublic ? v.value.closesAt : "")[0].rules, "شروط");
});
