import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTrack,
  stationChapters,
  examNodeIndex,
  mergeRecords,
  deviceRecords,
  lessonIdFor,
  accountLessonRecords,
  accountExamUnits,
  readAccountState,
  recordLessonOnAccount,
  migrateToAccount,
  loadAccountProgress,
  recordMatchesStation,
  readQueue
} from '../../js/account-progress.js';

// 12 units x 4 lessons, as the Python track and its studio units are.
const pythonChapters = Array.from({ length: 12 }, (_, i) => ({
  title: 'unit ' + (i + 1),
  lessons: Array.from({ length: 4 }, (_, j) => ({ id: 'py-' + (i + 1) + '-' + (j + 1) }))
}));
const pythonPacks = Array.from({ length: 12 }, (_, i) => ({
  language: 'python',
  unit: i + 1,
  lessons: Array.from({ length: 4 }, (_, j) => ({ id: 'py-' + (i + 1) + '-' + (j + 1) }))
}));
// Java: 8 units x 2 lessons, and its map shows lessons only.
const javaChapters = Array.from({ length: 8 }, (_, i) => ({
  lessons: Array.from({ length: 2 }, (_, j) => ({ id: 'java-' + (i + 1) + '-' + (j + 1) }))
}));
const javaPacks = Array.from({ length: 8 }, (_, i) => ({
  language: 'java',
  unit: i + 1,
  lessons: [{ id: 'java-' + (i + 1) + '-1' }, { id: 'java-' + (i + 1) + '-2' }]
}));
const packs = [...pythonPacks, ...javaPacks];

function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    dump: () => Object.fromEntries(map)
  };
}

const okResponse = data => ({ ok: true, json: async () => data });

test('the Python map counts 48 lessons plus 12 unit exams as stations', () => {
  const stations = stationChapters({ language: 'python', chapters: pythonChapters, packs });
  assert.equal(stations.reduce((n, c) => n + c.lessons.length, 0), 60);
  assert.equal(examNodeIndex({ language: 'python', chapters: stations, packs, chapterIndex: 0 }), 4);
});

test('tracks whose map shows lessons only are left exactly as they are', () => {
  const stations = stationChapters({ language: 'java', chapters: javaChapters, packs });
  assert.equal(stations, javaChapters);
  assert.equal(computeTrack({ language: 'java', chapters: stations, packs, records: [], examUnits: {} }).total, 16);
});

test('stationChapters never adds a second exam node to a chapter that already has one', () => {
  const withExam = pythonChapters.map((c, i) => ({
    ...c,
    lessons: [...c.lessons, { id: 'exam-' + (i + 1), title: 'امتحان الوحدة ' + (i + 1) }]
  }));
  const stations = stationChapters({ language: 'python', chapters: withExam, packs });
  assert.equal(stations.reduce((n, c) => n + c.lessons.length, 0), 60);
});

test('an exam station counts only after its unit lessons and a passed exam', () => {
  const lessonsOnly = [0, 1, 2, 3].map(j => ({ language: 'python', chapter: 0, lesson: j, completed: true }));
  const withoutExam = computeTrack({ language: 'python', chapters: pythonChapters, packs, records: lessonsOnly, examUnits: {} });
  assert.equal(withoutExam.completed, 4);

  const passed = { python: new Set([1]) };
  const withExam = computeTrack({ language: 'python', chapters: pythonChapters, packs, records: lessonsOnly, examUnits: passed });
  assert.equal(withExam.completed, 5);

  // A pass on a unit whose lessons are not finished never marks the exam station.
  const early = computeTrack({ language: 'python', chapters: pythonChapters, packs, records: [], examUnits: passed });
  assert.equal(early.completed, 0);
});

test('the same account gives the same numbers on every screen', () => {
  const records = [{ language: 'python', chapter: 0, lesson: 0, completed: true }];
  const examUnits = { python: new Set() };
  const map = computeTrack({ language: 'python', chapters: pythonChapters, packs, records, examUnits });
  const dashboard = computeTrack({
    language: 'python',
    chapters: stationChapters({ language: 'python', chapters: pythonChapters, packs }),
    packs,
    records,
    examUnits
  });
  assert.equal(map.completed, dashboard.completed);
  assert.equal(map.total, dashboard.total);
  assert.equal(dashboard.completed, 1);
  assert.equal(dashboard.total, 60);
});

test('a station only matches a record from its own track', () => {
  // C++ lesson 5 and Python chapter 1's unit exam are both chapter 0, lesson 4.
  const cppRecord = { language: 'cpp', chapter: 0, lesson: 4, completed: true };
  const pythonExam = { language: 'python', chapter: 0, lesson: 4, legacyKey: '1_4' };
  assert.equal(recordMatchesStation(cppRecord, pythonExam), false);
  assert.equal(recordMatchesStation({ ...cppRecord, language: 'python' }, pythonExam), true);
  // A record written before records carried a language still counts.
  assert.equal(recordMatchesStation({ chapter: 0, lesson: 4, completed: true }, pythonExam), true);
  assert.equal(recordMatchesStation({ id: '1_4', completed: true }, pythonExam), true);
  assert.equal(recordMatchesStation({ ...cppRecord, completed: false }, pythonExam), false);
});

test('records merge to one per station and the account record wins', () => {
  const merged = mergeRecords([
    [{ language: 'python', chapter: 0, lesson: 1, completed: true, source: 'account' }],
    [{ language: 'python', chapter: 0, lesson: 1, completed: true, source: 'device' },
     { language: 'python', chapter: 0, lesson: 2, completed: true, source: 'device' }]
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find(r => r.lesson === 1).source, 'account');
});

test('device records are read from every shape the lesson pages have written', () => {
  const storage = fakeStorage({
    'codequest_lesson_progress_u1_python': JSON.stringify([{ chapter: 0, lesson: 0, completed: true }]),
    'codequest_u1_cody_python_completed_lessons': JSON.stringify(['2_1']),
    'cody_java_progress_u1': JSON.stringify({ 'java-1-2': { completed: true }, 'java-1-1': { completed: false } })
  });
  const records = deviceRecords({ uid: 'u1', storage });
  const keys = records.map(r => r.language + ':' + r.chapter + ':' + r.lesson).sort();
  assert.deepEqual(keys, ['java:0:1', 'python:0:0', 'python:1:1']);
});

test('account lessons map back to the station they belong to', () => {
  const records = accountLessonRecords({ lessons: { 'py-2-3': { recordedAt: 5 } }, packs });
  assert.deepEqual(records, [{ language: 'python', chapter: 1, lesson: 2, lessonId: 'py-2-3', completed: true, source: 'account', recordedAt: 5 }]);
  assert.equal(lessonIdFor({ language: 'python', chapter: 1, lesson: 2 }, packs), 'py-2-3');
});

test('passed unit exams are read per language', () => {
  const units = accountExamUnits({ exams: { 'python-1': { passed: true }, 'python-2': { passed: false }, 'java-3': { passed: true } } });
  assert.deepEqual([...units.python], [1]);
  assert.deepEqual([...units.java], [3]);
});

test('a failed account read is reported, never turned into an empty account', async () => {
  const off = await readAccountState({ uid: 'u1', token: 't', fetchFn: async () => ({ ok: false, status: 503 }) });
  assert.equal(off.ok, false);
  assert.equal(off.reason, 'http-503');

  const good = await readAccountState({
    uid: 'u1',
    token: 't',
    fetchFn: async () => okResponse({ success: true, lessons: { 'py-1-1': { recordedAt: 1 } }, exams: {}, wallet: { xp: 30, stars: 3, level: 1 } })
  });
  assert.equal(good.ok, true);
  assert.deepEqual(good.wallet, { known: true, xp: 30, stars: 3, level: 1 });
});

test('a finished lesson is recorded on the account, and a server failure keeps it queued for that account', async () => {
  const storage = fakeStorage();
  let calls = 0;
  const failing = async () => { calls++; return { ok: false, status: 503 }; };
  const failed = await recordLessonOnAccount({ uid: 'u1', language: 'python', chapter: 0, lesson: 1, token: 't', fetchFn: failing, packs, version: 'v1', storage });
  assert.equal(failed.ok, false);
  assert.equal(readQueue('u1', storage).length, 1);
  assert.equal(readQueue('u2', storage).length, 0);

  const accepted = await recordLessonOnAccount({ uid: 'u1', language: 'python', chapter: 0, lesson: 1, token: 't', fetchFn: async () => okResponse({ success: true }), packs, version: 'v1', storage });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.lessonId, 'py-1-2');
  assert.equal(readQueue('u1', storage).length, 0);
  assert.equal(calls, 1);
});

test('progress this device already had is moved into the account once', async () => {
  const storage = fakeStorage({
    'codequest_lesson_progress_u1_python': JSON.stringify([{ chapter: 0, lesson: 0, completed: true }, { chapter: 0, lesson: 1, completed: true }])
  });
  const sent = [];
  const first = await migrateToAccount({
    uid: 'u1',
    storage,
    packs,
    version: 'v1',
    token: 't',
    legacy: [],
    fetchFn: async (url, options) => { sent.push(JSON.parse(options.body)); return okResponse({ success: true }); }
  });
  assert.equal(first.imported, 2);
  assert.deepEqual(sent.map(p => p.lessonId).sort(), ['py-1-1', 'py-1-2']);

  const second = await migrateToAccount({ uid: 'u1', storage, packs, version: 'v1', token: 't', legacy: [], fetchFn: async () => { throw new Error('should not run'); } });
  assert.equal(second.already, true);
});

test('a migration that could not reach the account runs again next time', async () => {
  const storage = fakeStorage({
    'codequest_lesson_progress_u1_python': JSON.stringify([{ chapter: 0, lesson: 0, completed: true }])
  });
  const offline = await migrateToAccount({ uid: 'u1', storage, packs, version: 'v1', token: 't', legacy: [], fetchFn: async () => ({ ok: false, status: 503 }) });
  assert.equal(offline.ok, false);
  assert.equal(readQueue('u1', storage).length, 1);

  const sent = [];
  const retry = await migrateToAccount({ uid: 'u1', storage, packs, version: 'v1', token: 't', legacy: [], fetchFn: async (u, o) => { sent.push(JSON.parse(o.body)); return okResponse({ success: true }); } });
  assert.equal(retry.ok, true);
  // The queued copy and the migration both name the same lesson; the server treats the
  // second as a replay, so nothing is counted twice.
  assert.deepEqual([...new Set(sent.map(p => p.lessonId))], ['py-1-1']);
  assert.equal(readQueue('u1', storage).length, 0);
});

test('a lesson that could not be sent last time goes on the next screen that opens', async () => {
  const storage = fakeStorage({
    'cq_acct_migrated_v1_u1': '1',
    'cq_acct_queue_v1_u1': JSON.stringify([{ language: 'python', lessonId: 'py-1-1', version: 'v1' }])
  });
  const sent = [];
  const out = await migrateToAccount({
    uid: 'u1',
    storage,
    packs,
    version: 'v1',
    token: 't',
    legacy: [],
    fetchFn: async (url, options) => { sent.push(JSON.parse(options.body)); return okResponse({ success: true }); }
  });
  assert.equal(out.already, true);
  assert.deepEqual(sent.map(p => p.lessonId), ['py-1-1']);
  assert.equal(readQueue('u1', storage).length, 0);
});

test('a screen sees the account record and this device together, and knows when the account failed', async () => {
  const storage = fakeStorage({
    'codequest_lesson_progress_u1_python': JSON.stringify([{ chapter: 0, lesson: 3, completed: true }])
  });
  const online = await loadAccountProgress({
    uid: 'u1',
    storage,
    packs,
    token: 't',
    fetchFn: async () => okResponse({ success: true, lessons: { 'py-1-1': { recordedAt: 1 } }, exams: { 'python-1': { passed: true } }, wallet: { xp: 10, stars: 1 } })
  });
  assert.equal(online.ok, true);
  assert.equal(online.records.length, 2);
  assert.equal(online.examUnits.python.has(1), true);

  const offline = await loadAccountProgress({ uid: 'u1', storage, packs, token: 't', fetchFn: async () => ({ ok: false, status: 503 }) });
  assert.equal(offline.ok, false);
  assert.equal(offline.records.length, 1, 'the device record still shows');
});
