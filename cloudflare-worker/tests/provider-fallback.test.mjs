// Fallback chain, part 2: when the public runner gives no verdict, the Worker asks paiza.io, then Wandbox, then the
// built-in interpreter. Mock providers and in-memory storage: this proves routing, ordering and the safety rules
// (verdicts stay server-side, a flaky provider never flips a verdict), not the providers' own behaviour.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { boot } from "./helpers-boot.mjs";
const index = JSON.parse(fs.readFileSync(new URL("../curriculum-index.json", import.meta.url), "utf8"));
const q = index.quizzes["python-1"];
const expected = q.code[0].tests[0].expected;
const body = { language: "python", unit: 1, item: 0, bank: q.h, code: 'print(4 + 5)\nprint("Go")' };
const limiter = { idFromName: x => x, get: () => ({ fetch: async () => new Response(JSON.stringify({ allowed: true }), { status: 200 }) }) };
const judgeDown = async () => ({ ok: false, status: 502, json: async () => ({}) });
const paizaCreate = async () => ({ ok: true, status: 200, json: async () => ({ id: "job1" }) });
const paizaDetails = mode => async () => ({ ok: true, status: 200, json: async () => mode.kind === "compile" ? { status: "completed", build_result: "failure", exit_code: null, stdout: "" } : mode.kind === "runtime" ? { status: "completed", build_result: "success", exit_code: "1", stdout: "", stderr: "boom" } : { status: "completed", build_result: "success", exit_code: "0", stdout: mode.stdout } });
const wandboxResp = mode => async () => mode.kind === "down" ? { ok: false, status: 500, json: async () => ({}) } : { ok: true, status: 200, json: async () => mode.kind === "runtime" ? { status: "1", program_output: "", program_error: "boom" } : { status: "0", program_output: mode.stdout } };
// One fake network: Judge0 always down, paiza and Wandbox answer per test. Records every request for the assertions.
function net({ paiza = { kind: "down" }, wandbox = { kind: "down" } } = {}) {
  const calls = [];
  const impl = async (url, opts = {}) => {
    const u = String(url);
    calls.push({ url: u, headers: opts.headers || {}, body: typeof opts.body === "string" ? opts.body : "" });
    if (u.startsWith("https://api.paiza.io/runners/create")) return paiza.kind === "down" ? { ok: false, status: 502, json: async () => ({}) } : paizaCreate();
    if (u.startsWith("https://api.paiza.io/runners/get_details")) return paizaDetails(paiza)();
    if (u.startsWith("https://wandbox.org/")) return wandboxResp(wandbox)();
    return judgeDown();
  };
  impl.calls = calls;
  return impl;
}
const hits = (net, part) => net.calls.filter(c => c.url.includes(part)).length;

test("quiz code task: primary down, paiza verifies the reference solution", async () => {
  const fetchImpl = net({ paiza: { kind: "ok", stdout: expected } });
  const { call } = boot({ fetchImpl });
  const r = await call("/api/progress/code-task", { token: "tokA", body });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.passed, true);
  assert.equal(hits(fetchImpl, "api.paiza.io"), 2);
});
test("quiz code task: paiza output is compared on the server, a wrong answer is never credited", async () => {
  const { call } = boot({ fetchImpl: net({ paiza: { kind: "ok", stdout: "9\nGoo" } }) });
  const r = await call("/api/progress/code-task", { token: "tokA", body });
  assert.equal(r.status, 200);
  assert.equal(r.data.passed, false);
});
test("quiz code task: paiza unavailable, Wandbox verifies the same solution", async () => {
  const fetchImpl = net({ wandbox: { kind: "ok", stdout: expected } });
  const { call } = boot({ fetchImpl });
  const r = await call("/api/progress/code-task", { token: "tokA", body });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.passed, true);
  assert.equal(hits(fetchImpl, "wandbox.org"), 1);
});
test("quiz code task: one flaky sandbox cannot turn a correct solution into a wrong one", async () => {
  const { call } = boot({ fetchImpl: net({ paiza: { kind: "runtime" }, wandbox: { kind: "ok", stdout: expected } }) });
  const r = await call("/api/progress/code-task", { token: "tokA", body });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.passed, true);
});
test("quiz code task: both fallbacks ran it and it failed, so the answer is wrong, not an error", async () => {
  const { call } = boot({ fetchImpl: net({ paiza: { kind: "runtime" }, wandbox: { kind: "runtime" } }) });
  const r = await call("/api/progress/code-task", { token: "tokA", body });
  assert.equal(r.status, 200);
  assert.equal(r.data.passed, false);
});
test("quiz code task: a compile error from a fallback is a real verdict", async () => {
  const { call } = boot({ fetchImpl: net({ paiza: { kind: "compile" } }) });
  const r = await call("/api/progress/code-task", { token: "tokA", body });
  assert.equal(r.status, 200);
  assert.equal(r.data.passed, false);
});
test("quiz code task: every provider down still fails closed with a retryable error", async () => {
  const { call } = boot({ fetchImpl: net({}) });
  const r = await call("/api/progress/code-task", { token: "tokA", body: { ...body, code: "import os\nprint(os.name)" } });
  assert.equal(r.status, 503);
  assert.equal(r.data.message, "executor_unavailable");
});
test("unscored run: primary down, paiza output reaches the learner and names the provider", async () => {
  const fetchImpl = net({ paiza: { kind: "ok", stdout: "12\n" } });
  const { call, env } = boot({ fetchImpl });
  env.CODE_EXECUTION_LIMITER = limiter;
  const r = await call("/api/code/run", { token: "tokA", body: { language: "cpp", code: '#include <iostream>\nint main() { std::cout << 3 * 4 << std::endl; }', stdin: "" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ok, true);
  assert.equal(r.data.stdout.trim(), "12");
  assert.equal(r.data.via, "paiza");
});
test("unscored run: Java never asks Wandbox, which cannot build a public class Main there", async () => {
  const fetchImpl = net({});
  const { call, env } = boot({ fetchImpl });
  env.CODE_EXECUTION_LIMITER = limiter;
  const r = await call("/api/code/run", { token: "tokA", body: { language: "java", code: "public class Main { public static void main(String[] a) { System.out.println(7); } }", stdin: "" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(hits(fetchImpl, "wandbox.org"), 0);
  assert.equal(r.data.via, "builtin");
});
test("no key or token of ours is ever sent to a fallback provider", async () => {
  const fetchImpl = net({ paiza: { kind: "ok", stdout: expected }, wandbox: { kind: "ok", stdout: expected } });
  const { call } = boot({ fetchImpl });
  await call("/api/progress/code-task", { token: "tokA", body });
  const ours = fetchImpl.calls.filter(c => /paiza\.io|wandbox\.org/.test(c.url));
  assert.ok(ours.length > 0);
  for (const c of ours) {
    const headers = JSON.stringify(c.headers).toLowerCase();
    assert.ok(!headers.includes("authorization"), c.url);
    assert.ok(!headers.includes("bearer"), c.url);
  }
  const paizaBody = ours.filter(c => c.url.includes("create")).map(c => c.body).join("&");
  assert.ok(paizaBody.includes("api_key=guest"), paizaBody);
});

test("public probe reports each fallback without running learner code", async () => {
  const fetchImpl = net({ paiza: { kind: "ok", stdout: "7\n" }, wandbox: { kind: "down" } });
  const { call } = boot({ fetchImpl });
  const r = await call("/api/code/providers", { method: "GET", origin: "https://codequest-mu-six.vercel.app" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.paiza.ok, true);
  assert.equal(r.data.wandbox.ok, false);
  assert.equal(r.data.wandbox.reason, "executor_unavailable");
  for (const c of fetchImpl.calls) {
    assert.ok(!/authorization/i.test(JSON.stringify(c.headers)), "no token is sent to a provider");
    assert.ok(!c.body.includes("Bearer"), "no token in a provider body");
  }
});
test("the probe is cached so it cannot be used to hammer a provider", async () => {
  const fetchImpl = net({ paiza: { kind: "ok", stdout: "7\n" }, wandbox: { kind: "ok", stdout: "7\n" } });
  const { call } = boot({ fetchImpl });
  await call("/api/code/providers", { method: "GET" });
  const before = fetchImpl.calls.length;
  await call("/api/code/providers", { method: "GET" });
  assert.equal(fetchImpl.calls.length, before, "the second call is answered from the cache");
});
