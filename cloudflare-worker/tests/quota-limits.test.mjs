// The per-account daily run quota: 100 runs, a Cairo day, a visible counter and a refund when the service fails.
import test from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers-boot.mjs";

function limiter() {
  const { sb } = boot({});
  sb.Intl = Intl; // the sandbox omits Intl; the Workers runtime has it, and the day key is read from the Cairo timezone
  const store = new Map();
  const state = { storage: { async transaction(fn) { return fn({ get: async k => store.get(k), put: async (k, v) => store.set(k, v) }); } } };
  return new sb.CodeExecutionLimiter(state);
}
const call = (lim, path, body) => lim.fetch(new Request("https://quota.internal" + path, { method: "POST", body: JSON.stringify(body) }));

test("a learner gets 100 runs a day, then a message that names the limit and the reset", async () => {
  const lim = limiter();
  let last;
  for (let i = 0; i < 100; i++) {
    const res = await call(lim, "/check", { uid: "u1" });
    assert.equal(res.status, 200, "run " + (i + 1));
    last = await res.json();
  }
  assert.equal(last.allowed, true);
  assert.equal(last.limit, 100);
  assert.equal(last.remaining, 0);
  assert.ok(last.resetAt, "the reset moment is returned");
  const left = Date.parse(last.resetAt) - Date.now();
  assert.ok(left > 0 && left <= 24 * 3600 * 1000, "reset is within the next day");

  const blocked = await call(lim, "/check", { uid: "u1" });
  assert.equal(blocked.status, 429);
  const body = await blocked.json();
  assert.equal(body.allowed, false);
  assert.match(body.message, /100/);
  assert.match(body.message, /نص الليل/);
  assert.match(body.message, /القاهرة/);
  assert.equal(body.remaining, 0);
});

test("a run the service could not perform is given back, and only one", async () => {
  const lim = limiter();
  await call(lim, "/check", { uid: "u2" });
  const refund = await (await call(lim, "/code-refund", { uid: "u2" })).json();
  assert.equal(refund.refunded, true);
  assert.equal(refund.remaining, 100);
  const again = await (await call(lim, "/code-refund", { uid: "u2" })).json();
  assert.equal(again.refunded, false, "an account with no run to give back is not credited twice");
  const after = await (await call(lim, "/check", { uid: "u2" })).json();
  assert.equal(after.remaining, 99);
});

test("the refund never touches another account's count", async () => {
  const lim = limiter();
  await call(lim, "/check", { uid: "a" });
  await call(lim, "/code-refund", { uid: "b" });
  const a = await (await call(lim, "/check", { uid: "a" })).json();
  assert.equal(a.remaining, 98, "both of a's runs are still counted, and the empty refund credited nobody");
});
