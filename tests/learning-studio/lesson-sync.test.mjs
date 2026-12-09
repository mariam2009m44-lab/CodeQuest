import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLessonPayload, postLesson, syncLesson, flushPending, readPending, queuePending, importedOnce, importDeviceProgress, pendingCount } from '../../learning-studio/lesson-sync.mjs';

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m }; };
const jsonResponse = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const okFetch = () => async () => jsonResponse(200, { success: true, replay: false });
const failFetch = status => async () => jsonResponse(status, { success: false });
const PACKS = [{ language: 'python', unit: 1, lessons: [{ id: 'a1' }, { id: 'a2' }] }];

test('a lesson payload carries the lesson id and version, never a score or a pass flag', () => {
  const p = buildLessonPayload({ language: 'python', lessonId: 'a1', version: 'v1' });
  assert.deepEqual(p, { language: 'python', lessonId: 'a1', version: 'v1' });
  assert.equal(buildLessonPayload({ language: 'python' }), null);
  assert.equal(buildLessonPayload({ lessonId: 'a1' }), null);
});

test('nothing is sent without an account token, and a server error is retryable', async () => {
  const payload = buildLessonPayload({ language: 'python', lessonId: 'a1' });
  assert.equal((await postLesson({ getToken: async () => null, fetchFn: okFetch(), payload })).sent, false);
  assert.equal((await postLesson({ getToken: async () => { throw new Error('x'); }, fetchFn: okFetch(), payload })).sent, false);
  const down = await postLesson({ getToken: async () => 't', fetchFn: failFetch(503), payload });
  assert.equal(down.ok, false); assert.equal(down.retryable, true);
  const bad = await postLesson({ getToken: async () => 't', fetchFn: failFetch(400), payload });
  assert.equal(bad.retryable, false);
  const good = await postLesson({ getToken: async () => 't', fetchFn: okFetch(), payload });
  assert.equal(good.ok, true);
});

test('a failed save stays queued for that account, a success clears it, retries are bounded', async () => {
  const storage = mem();
  const payload = buildLessonPayload({ language: 'python', lessonId: 'a1' });
  const first = await syncLesson({ uid: 'u1', storage, getToken: async () => 't', fetchFn: failFetch(503), payload });
  assert.equal(first.ok, false);
  assert.equal(readPending('u1', storage).length, 1);
  assert.equal(readPending('u2', storage).length, 0, 'the queue belongs to one account');
  const second = await syncLesson({ uid: 'u1', storage, getToken: async () => 't', fetchFn: okFetch(), payload });
  assert.equal(second.ok, true);
  assert.equal(readPending('u1', storage).length, 0);
});

test('the queue keeps at most twenty lessons and drops a lesson after three attempts', async () => {
  const storage = mem();
  for (let i = 0; i < 25; i++) queuePending('u1', storage, { language: 'python', lessonId: 'l' + i, version: 'v1' });
  assert.equal(pendingCount('u1', storage), 20);
  const payload = buildLessonPayload({ language: 'python', lessonId: 'x1' });
  for (let i = 0; i < 3; i++) await syncLesson({ uid: 'u1', storage, getToken: async () => 't', fetchFn: failFetch(503), payload });
  assert.equal(readPending('u1', storage).find(x => x.lessonId === 'x1').attempts, 3);
  await flushPending({ uid: 'u1', storage, getToken: async () => 't', fetchFn: failFetch(503) });
  assert.equal(readPending('u1', storage).some(x => x.lessonId === 'x1'), false, 'given up after the cap');
});

test('device lessons are imported once, mapped to lesson ids, and never marked verified', async () => {
  const storage = mem();
  storage.setItem('codequest_lesson_progress_u1_python', JSON.stringify([{ chapter: 0, lesson: 0, completed: true, source: 'studio-device-only' }, { chapter: 0, lesson: 9, completed: true }]));
  const bodies = [];
  const fetchFn = async (url, opts) => { bodies.push(JSON.parse(opts.body)); return jsonResponse(200, { success: true }); };
  const first = await importDeviceProgress({ uid: 'u1', storage, getToken: async () => 't', fetchFn, packs: PACKS });
  assert.equal(first.imported, 1, 'only the lesson that maps to a real id is sent');
  assert.deepEqual(bodies[0], { language: 'python', lessonId: 'a1', version: 'v1' });
  assert.equal(importedOnce('u1', storage), true);
  const second = await importDeviceProgress({ uid: 'u1', storage, getToken: async () => 't', fetchFn, packs: PACKS });
  assert.equal(second.imported, 0);
  assert.equal(second.reason, 'already-imported');
});

import { hydrateFromAccount } from '../../learning-studio/lesson-sync.mjs';
test('account lessons fill the device record once; a failed read changes nothing', async () => {
  const storage = mem();
  const ok = async () => jsonResponse(200, { success: true, lessons: { a2: { verified: false } } });
  const r = await hydrateFromAccount({ uid: 'u1', storage, getToken: async () => 't', fetchFn: ok, packs: PACKS });
  assert.equal(r.added, 1);
  assert.deepEqual(JSON.parse(storage.getItem('codequest_lesson_progress_u1_python')).map(x => [x.chapter, x.lesson]), [[0, 1]]);
  assert.equal((await hydrateFromAccount({ uid: 'u1', storage, getToken: async () => 't', fetchFn: ok, packs: PACKS })).added, 0);
  const s2 = mem();
  const bad = await hydrateFromAccount({ uid: 'u1', storage: s2, getToken: async () => 't', fetchFn: failFetch(503), packs: PACKS });
  assert.equal(bad.ok, false); assert.equal(s2.getItem('codequest_lesson_progress_u1_python'), null);
  assert.equal((await hydrateFromAccount({ uid: 'u1', storage: mem(), getToken: async () => null, fetchFn: ok, packs: PACKS })).ok, false);
});
