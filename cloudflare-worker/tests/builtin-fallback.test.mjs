// Fallback verifier: when the public runner gives no verdict, practice tasks (Python/C++/Java intro subset) are checked with the built-in
// interpreter. Mock provider, in-memory storage. It proves routing and safety rules; it does not prove the interpreter matches a real compiler beyond the lesson subset.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { boot } from "./helpers-boot.mjs";
const practice = JSON.parse(fs.readFileSync(new URL("../practice-index.json", import.meta.url), "utf8"));
const down = async () => ({ ok: false, status: 502, json: async () => ({}) });
const unreachable = async () => { throw new Error("offline"); };
const verdict = id => async (u, o) => (o && o.method === "POST" ? { ok: true, status: 201, json: async () => ({ token: "t" }) } : { ok: true, status: 200, json: async () => ({ status: { id }, stdout: "" }) });
const bodyFor = (pid, phase, code) => ({ language: practice[pid].language, lessonId: pid, phase, bank: practice[pid][phase].h, code });
test("runner down: correct Python practice answer is credited", async () => {
  const { call } = boot({ fetchImpl: down });
  const r = await call("/api/progress/practice-task", { token: "tokA", body: bodyFor("py-1-1", "practice", 'print("Ready")') });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.passed, true);
});
test("runner unreachable: correct two-line Python answer is credited, a wrong approach is not", async () => {
  const { call } = boot({ fetchImpl: unreachable });
  const ok = await call("/api/progress/practice-task", { token: "tokA", body: bodyFor("py-1-2", "practice", 'print(4 + 3)\nprint("4 + 3")') });
  assert.equal(ok.data.passed, true);
  const wrong = await call("/api/progress/practice-task", { token: "tokB", body: bodyFor("py-1-2", "practice", 'print(7)\nprint("4 + 3")') });
  assert.equal(wrong.status, 200); assert.equal(wrong.data.passed, false);
});
test("runner down: correct C++ practice answer is credited", async () => {
  const { call } = boot({ fetchImpl: down });
  const ref = practice["cpp_l1"].practice.ref;
  const r = await call("/api/progress/practice-task", { token: "tokA", body: bodyFor("cpp_l1", "practice", ref) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.passed, true);
});
test("runner down: output the interpreter produces is compared with the stored expectation (wrong output is not credited)", async () => {
  const { sb } = boot({ fetchImpl: down });
  const r = await sb.executeForVerification({}, "python", 'print("Nope")', "", down, { builtin: true });
  assert.equal(r.ok, true); assert.equal(r.stdout.trim(), "Nope"); assert.notEqual(r.stdout.trim(), practice["py-1-1"].practice.cases[0].stdout);
});
test("unsupported code keeps the old behavior: no fallback verdict, executor_unavailable path", async () => {
  const { sb } = boot({ fetchImpl: down });
  const r = await sb.executeForVerification({}, "python", 'import os\nprint(os.name)', "", down, { builtin: true });
  assert.equal(r.ok, false); assert.ok(r.reason === "submit_502" || r.reason === "executor_unreachable" || r.reason === "timeout", r.reason);
});
test("quiz code tasks never use the fallback without an explicit opt-in", async () => {
  const { sb } = boot({ fetchImpl: down });
  const a = await sb.executeForVerification({}, "python", 'print("x")', "", down);
  assert.equal(a.ok, false, "no opt-in, no fallback");
  const b = await sb.executeForVerification({}, "javascript", 'console.log("x")', "", down);
  assert.equal(b.ok, false, "no opt-in, no fallback");
});

test("runner down: correct JavaScript practice answer is credited", async () => {
  const { call } = boot({ fetchImpl: down });
  const r = await call("/api/progress/practice-task", { token: "tokA", body: bodyFor("js_ch1_l1", "practice", practice["js_ch1_l1"].practice.ref) });
  assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.passed, true);
});
test("a real verdict (compile or runtime error from the provider) is never replaced by the fallback", async () => {
  const { sb } = boot({ fetchImpl: down });
  const r = await sb.executeForVerification({}, "python", 'print("Ready")', "", verdict(6), { builtin: true });
  assert.equal(r.ok, false); assert.equal(r.reason, "status_6");
});
