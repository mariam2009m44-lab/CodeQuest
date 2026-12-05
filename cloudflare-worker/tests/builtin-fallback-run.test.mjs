// Fallback chain, part 1: when the public runner gives no verdict, the same built-in interpreter that already verifies
// practice tasks (740aae1) also answers the unscored run endpoint and verifies quiz code tasks. Mock provider, in-memory
// storage. It proves routing and safety rules; it does not prove the interpreter matches a real compiler beyond the subset.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { boot } from "./helpers-boot.mjs";
const index = JSON.parse(fs.readFileSync(new URL("../curriculum-index.json", import.meta.url), "utf8"));
const q = index.quizzes["python-1"];
const body = { language: "python", unit: 1, item: 0, bank: q.h, code: 'print("x")' };
const down = async () => ({ ok: false, status: 502, json: async () => ({}) });
const unreachable = async () => { throw new Error("offline"); };
const limiter = { idFromName: x => x, get: () => ({ fetch: async () => new Response(JSON.stringify({ allowed: true }), { status: 200 }) }) };
const run = (language, code, stdin = "") => ({ language, code, stdin });

test("quiz code task: runner down, the reference solution is still verified and credited", async () => {
  const { call } = boot({ fetchImpl: down });
  // The server index stores the tests, not the reference: this is the solution from the public quiz file.
  const r = await call("/api/progress/code-task", { token: "tokA", body: { ...body, code: 'print(4 + 5)\nprint("Go")' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.passed, true);
});
test("quiz code task: a wrong answer is never credited by the fallback", async () => {
  const { call } = boot({ fetchImpl: down });
  const r = await call("/api/progress/code-task", { token: "tokA", body: { ...body, code: 'print("wrong")' } });
  assert.equal(r.status, 200);
  assert.equal(r.data.passed, false);
});
test("quiz code task: code the interpreter does not support still fails closed", async () => {
  const { call } = boot({ fetchImpl: down });
  const r = await call("/api/progress/code-task", { token: "tokA", body: { ...body, code: "import os\nprint(os.name)" } });
  assert.equal(r.status, 503);
  assert.equal(r.data.message, "executor_unavailable");
});
test("unscored run: runner down, supported C++ returns real interpreter output instead of an error", async () => {
  const { call, env } = boot({ fetchImpl: down });
  env.CODE_EXECUTION_LIMITER = limiter;
  const r = await call("/api/code/run", { token: "tokA", body: run("cpp", '#include <iostream>\nint main() {\n  std::cout << 3 * 4 << std::endl;\n}') });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ok, true);
  assert.equal(r.data.stdout.trim(), "12");
  assert.equal(r.data.via, "builtin");
});
test("unscored run: runner unreachable, supported Java returns real interpreter output", async () => {
  const { call, env } = boot({ fetchImpl: unreachable });
  env.CODE_EXECUTION_LIMITER = limiter;
  const r = await call("/api/code/run", { token: "tokA", body: run("java", 'public class Main {\n  public static void main(String[] args) {\n    System.out.println(7);\n  }\n}') });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.ok, true);
  assert.equal(r.data.stdout.trim(), "7");
});
test("unscored run: unsupported code keeps the honest error, no guessed output", async () => {
  const { call, env } = boot({ fetchImpl: down });
  env.CODE_EXECUTION_LIMITER = limiter;
  const r = await call("/api/code/run", { token: "tokA", body: run("cpp", '#include <iostream>\n#include <vector>\nint main() {\n  std::vector<int> v;\n  std::cout << v.size() << std::endl;\n}') });
  assert.equal(r.status, 503);
  assert.equal(r.data.ok, undefined);
  assert.equal(r.data.success, false);
});
test("unscored run: a real verdict from the provider is never replaced", async () => {
  const verdict = id => async (u, o) => (o && o.method === "POST" ? { ok: true, status: 201, json: async () => ({ token: "t" }) } : { ok: true, status: 200, json: async () => ({ status: { id }, stdout: "" }) });
  const { call, env } = boot({ fetchImpl: verdict(6) });
  env.CODE_EXECUTION_LIMITER = limiter;
  const r = await call("/api/code/run", { token: "tokA", body: run("cpp", '#include <iostream>\nint main() {\n  std::cout << 1 << std::endl;\n}') });
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, false, "a compile error stays a compile error");
  assert.notEqual(r.data.via, "builtin");
});
