import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAccountLessons } from '../../learning-studio/lesson-sync.mjs';
import { accountRecords, fetchAccountLessons, hydrateAccountLessons } from '../../learning-studio/progress-reader.mjs';

const packs = [
  { language: 'python', unit: 1, lessons: [{ id: 'py-1-1' }, { id: 'py-1-2' }] },
  { language: 'javascript', unit: 1, lessons: [{ id: 'js-1-1' }] }
];

function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    dump: () => Object.fromEntries(map)
  };
}

const okResponse = lessons => ({ ok: true, json: async () => ({ success: true, lessons }) });

test('account lessons become chapter/lesson records without claiming a pass', () => {
  const records = accountRecords({ lessons: { 'py-1-2': { recordedAt: 1700000000 } }, packs });
  assert.deepEqual(records, [
    { language: 'python', chapter: 0, lesson: 1, completed: true, source: 'account', updatedAt: 1700000000 }
  ]);
  assert.equal(records[0].serverVerified, undefined);
  assert.equal(records[0].passed, undefined);
});

test('applying account lessons never duplicates a lesson already on this device', () => {
  const storage = fakeStorage({
    'codequest_lesson_progress_u1_python': JSON.stringify([{ chapter: 0, lesson: 0, completed: true }])
  });
  const added = applyAccountLessons({
    uid: 'u1', storage, packs,
    lessons: { 'py-1-1': {}, 'py-1-2': {}, 'js-1-1': {} }
  });
  assert.equal(added, 2);
  const python = JSON.parse(storage.getItem('codequest_lesson_progress_u1_python'));
  assert.equal(python.length, 2);
  assert.equal(python.filter(x => x.source === 'account').length, 1);
  const js = JSON.parse(storage.getItem('codequest_lesson_progress_u1_javascript'));
  assert.deepEqual(js, [{ id: 'studio-javascript-1-0', chapter: 0, lesson: 0, completed: true, source: 'account' }]);
});

test('a failed or empty account read is reported, never turned into zero progress', async () => {
  const noToken = await fetchAccountLessons({ getToken: async () => null, fetchFn: async () => okResponse({}) });
  assert.deepEqual(noToken, { ok: false, lessons: null });

  const bad = await fetchAccountLessons({ getToken: async () => 't', fetchFn: async () => ({ ok: false, status: 500 }) });
  assert.deepEqual(bad, { ok: false, lessons: null });

  const shape = await fetchAccountLessons({ getToken: async () => 't', fetchFn: async () => ({ ok: true, json: async () => ({ success: false }) }) });
  assert.deepEqual(shape, { ok: false, lessons: null });

  const thrown = await fetchAccountLessons({ getToken: async () => 't', fetchFn: async () => { throw new Error('offline'); } });
  assert.deepEqual(thrown, { ok: false, lessons: null });

  const storage = fakeStorage();
  const r = await hydrateAccountLessons({
    uid: 'u1', storage, packs,
    getToken: async () => 't', fetchFn: async () => { throw new Error('offline'); }
  });
  assert.deepEqual(r, { ok: false, added: 0 });
  assert.deepEqual(storage.dump(), {});
});

test('one page load shares a single account read and records what it finds', async () => {
  let calls = 0;
  const storage = fakeStorage();
  const opts = {
    uid: 'u2', storage, packs,
    getToken: async () => 't',
    fetchFn: async () => { calls++; return okResponse({ 'py-1-1': { recordedAt: 1 } }); }
  };
  const [a, b] = await Promise.all([hydrateAccountLessons(opts), hydrateAccountLessons(opts)]);
  assert.equal(calls, 1);
  assert.deepEqual(a, { ok: true, added: 1 });
  assert.deepEqual(b, { ok: true, added: 1 });
  const python = JSON.parse(storage.getItem('codequest_lesson_progress_u2_python'));
  assert.equal(python.length, 1);
  assert.equal(python[0].chapter, 0);
  assert.equal(python[0].lesson, 0);
});
