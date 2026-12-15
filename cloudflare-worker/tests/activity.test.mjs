import test from "node:test";
import assert from "node:assert/strict";
import { emptyActivity, recordActivity, readActivity, KINDS, KEEP_DAYS, MAX_PER_DAY, MAX_EVENTS } from "../activity-core.js";

const T0 = Date.parse("2026-12-08T10:00:00Z");

test("only known kinds and clean page names are stored", () => {
  const s = emptyActivity();
  assert.equal(recordActivity(s, { kind: "page", page: "store.html" }, T0).ok, true);
  assert.equal(recordActivity(s, { kind: "nope" }, T0).ok, false);
  assert.equal(recordActivity(s, { kind: "page", page: "../../etc/passwd" }, T0).ok, false);
  assert.equal(recordActivity(s, { kind: "page", page: "a?b=c" }, T0).ok, false);
  const out = readActivity(s, T0);
  assert.equal(out.total, 1);
  assert.equal(out.items[0].page, "store");
});

test("a lesson or game event needs no page name", () => {
  const s = emptyActivity();
  assert.equal(recordActivity(s, { kind: "lesson_done" }, T0).ok, true);
  assert.equal(recordActivity(s, { kind: "game", page: "game-quiz" }, T0).ok, true);
  assert.equal(readActivity(s, T0).items.length, 2);
  assert.ok(KINDS.includes("certificate"));
});

test("a busy day is capped and old days are dropped after the window", () => {
  const s = emptyActivity();
  for (let i = 0; i < MAX_PER_DAY + 25; i++) recordActivity(s, { kind: "page", page: "p" + i }, T0 + i);
  assert.equal(readActivity(s, T0).total, MAX_PER_DAY);
  for (let d = 0; d < KEEP_DAYS + 5; d++) recordActivity(s, { kind: "signin" }, T0 + d * 864e5);
  const days = Object.keys(s.days);
  assert.equal(days.length, KEEP_DAYS);
});

test("an identical event inside five seconds is stored once", async () => {
  const { recordActivity: rec, readActivity: read } = await import("../activity-core.js");
  const s = emptyActivity();
  rec(s, { kind: "page", page: "dashboard" }, T0);
  rec(s, { kind: "page", page: "dashboard" }, T0 + 1200);
  assert.equal(read(s, T0).total, 1);
  rec(s, { kind: "page", page: "dashboard" }, T0 + 9000);
  assert.equal(read(s, T0).total, 2);
});

test("a very busy account keeps at most MAX_EVENTS events, oldest day first out", () => {
  const s = emptyActivity();
  for (let d = 0; d < 60; d++) for (let i = 0; i < MAX_PER_DAY; i++) recordActivity(s, { kind: "page", page: "dashboard" }, T0 + d * 864e5 + i);
  let total = 0;
  for (const k of Object.keys(s.days)) total += s.days[k].length;
  assert.ok(total <= MAX_EVENTS, "the whole ring stays under the cap, got " + total);
  assert.ok(Object.keys(s.days).length <= KEEP_DAYS);
  const days = Object.keys(s.days).sort();
  assert.equal(days[days.length - 1], new Date(T0 + 59 * 864e5).toISOString().slice(0, 10), "the newest day is always kept");
});
