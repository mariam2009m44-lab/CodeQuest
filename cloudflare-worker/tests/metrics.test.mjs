// Aggregate metrics: counters only, admin-only read, no ids stored. Fixture tokens.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers-boot.mjs";
import * as M from "../metrics-core.js";
const P = "/api/academy/";
async function world() { const w = boot({}); w.env.ACADEMY_APPLICATIONS = "on"; w.env.ACADEMY_ADMIN_UIDS = "uidE"; return { w, c: (p, token, body = {}) => w.call(P + p, { token, body }) }; }
test("distinct accounts counted once a day; only counters stored; admin-only read", async () => {
  const { w, c } = await world();
  assert.equal((await c("metrics/ping", "tokA", { kind: "visit", newDevice: true })).status, 200);
  await c("metrics/ping", "tokA", { kind: "lesson", name: "python-01" });
  await c("metrics/ping", "tokB", { kind: "visit" });
  await c("metrics/ping", "tokB", { kind: "game", name: "snake" });
  assert.equal((await c("metrics/ping", "tokB", { kind: "bogus" })).status, 400);
  assert.equal((await c("metrics/ping", "tokB", { kind: "game", name: "<script>" })).status, 200);
  assert.equal((await c("admin/metrics", "tokA")).status, 403);
  const r = await c("admin/metrics", "tokE");
  assert.equal(r.status, 200);
  const d = r.data.days[r.data.days.length - 1];
  assert.equal(d.active, 2); assert.equal(d.visits, 2); assert.equal(d.newDevices, 1);
  assert.deepEqual(r.data.topLessons, [{ name: "python-01", count: 1 }]);
  assert.deepEqual(r.data.topGames, [{ name: "snake", count: 1 }]);
  const text = JSON.stringify(r.data);
  assert.ok(!text.includes("uidA") && !text.includes("uidB"));
});
test("hash list resets on a new day and old days are pruned", async () => {
  const m = M.emptyMetrics(); const t = Date.UTC(2026, 0, 1);
  await M.recordPing(m, "u", { kind: "visit" }, t); await M.recordPing(m, "u", { kind: "visit" }, t + 864e5);
  assert.equal(m.hashes.list.length, 1); assert.equal(Object.keys(m.days).length, 2);
  for (let i = 2; i < 100; i++) await M.recordPing(m, "u", { kind: "visit" }, t + i * 864e5);
  assert.equal(Object.keys(m.days).length, M.KEEP_DAYS);
});

test('all-time total, joined per day and lesson histogram are aggregate only', async () => {
  const m = M.emptyMetrics(), t = Date.parse('2026-12-05T10:00:00Z');
  for (const u of ['a', 'b', 'c']) await M.recordPing(m, u, { kind: 'visit', newDevice: true }, t);
  for (let i = 0; i < 5; i++) await M.recordPing(m, 'a', { kind: 'lesson', name: 'cpp-l' + i }, t);
  await M.recordPing(m, 'b', { kind: 'lesson', name: 'cpp-l1' }, t);
  await M.recordPing(m, 'a', { kind: 'visit' }, t + 864e5);
  await M.recordPing(m, 'd', { kind: 'visit' }, t + 864e5);
  const r = M.readMetrics(m, t + 864e5, 2);
  assert.equal(r.total, 4);
  assert.deepEqual(r.hist.map(h => h.count), [2, 1, 1, 0]);
  assert.deepEqual(r.days.map(d => d.joined), [3, 1]);
  const raw = JSON.stringify(m);
  for (const id of ['"a"', '"b"', '"c"', '"d"']) assert.ok(!raw.includes(id), 'no account id stored');
});
test('account cap stops growth and flags it', async () => {
  const m = M.emptyMetrics(), t = Date.parse('2026-12-05T10:00:00Z');
  m.acc = Object.fromEntries(Array.from({ length: M.MAX_ACCOUNTS }, (_, i) => ['x' + i, 0]));
  await M.recordPing(m, 'new', { kind: 'visit' }, t);
  assert.equal(Object.keys(m.acc).length, M.MAX_ACCOUNTS);
  assert.equal(M.readMetrics(m, t, 1).capped, true);
});

test("owner roster: names, last sign-in and lessons for the admin only; no uid, email or contact details", async () => {
  const { c } = await world();
  await c("metrics/ping", "tokA", { kind: "visit", name: "Sara Test" });
  await c("metrics/ping", "tokA", { kind: "lesson", name: "cpp-cpp_l1" });
  await c("metrics/ping", "tokA", { kind: "lesson", name: "cpp-cpp_l2" });
  await c("metrics/ping", "tokB", { kind: "visit", name: "someone@example.com" });
  assert.equal((await c("admin/metrics", "tokA")).status, 403);
  const r = await c("admin/metrics", "tokE");
  assert.equal(r.status, 200);
  assert.equal(r.data.people.total, 2);
  const byName = Object.fromEntries(r.data.people.items.map(p => [p.name, p]));
  assert.equal(byName["Sara Test"].lessons, 2);
  assert.ok(byName[""], "a contact-like name is dropped, the account stays listed with no name");
  const text = JSON.stringify(r.data);
  assert.ok(!text.includes("uidA") && !text.includes("uidB") && !text.includes("@"));
});
test("cleanName drops emails, links and phone-like text", () => {
  for (const bad of ["a@b.co", "https://x.y", "www.site.com", "01507938088", "+201507938088"]) assert.equal(M.cleanName(bad), "");
  assert.equal(M.cleanName("  Sara   Test "), "Sara Test");
  assert.equal(M.cleanName("مريم أحمد"), "مريم أحمد");
});
