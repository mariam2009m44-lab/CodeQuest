// Cody's instructions must never let a reply address the learner with gendered wording (the screenshot showed "يا راجل").
// Mock provider and in-memory storage: this checks the instruction that is actually sent, not the model's output.
import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers-boot.mjs";
const limiter = { idFromName: x => x, get: () => ({ fetch: async () => new Response(JSON.stringify({ allowed: true }), { status: 200 }) }) };
function capture() {
  const seen = [];
  const fetchImpl = async (url, opts = {}) => {
    seen.push({ url: String(url), body: typeof opts.body === "string" ? opts.body : "" });
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "أهلاً، خلينا نشوف السؤال مع بعض." }] } }] }), { status: 200 });
  };
  fetchImpl.seen = seen;
  return fetchImpl;
}
const ask = async () => {
  const fetchImpl = capture();
  const { call, env } = boot({ fetchImpl });
  env.GEMINI_API_KEY = "fixture-only";
  env.CODE_EXECUTION_LIMITER = limiter;
  const r = await call("/api/cody/chat", { token: "tokA", body: { question: "اشرح لي معلومة في 1000 سطر" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const sent = fetchImpl.seen.find(x => x.url.includes("generativelanguage"));
  assert.ok(sent, "the model request was made");
  const payload = JSON.parse(sent.body);
  return payload.systemInstruction.parts[0].text;
};
test("Cody is told never to address the learner with gendered wording", async () => {
  const instruction = await ask();
  assert.match(instruction, /without gendered wording/);
  assert.match(instruction, /يا راجل/);
  assert.match(instruction, /يا بنتي/);
  assert.match(instruction, /never guess/i);
  assert.match(instruction, /خلينا/);
  assert.ok(!/fixture-only/.test(instruction), "no key ever reaches the instruction");
});
test("the neutral-wording rule sits beside the language rule, not replacing it", async () => {
  const instruction = await ask();
  assert.match(instruction, /natural, clear Egyptian Arabic/);
  assert.match(instruction, /warm, playful tone/);
});
