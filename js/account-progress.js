// One answer to "what has this account finished?" for every screen.
//
// The signed-in account is the record. This device keeps a cache so a lesson page
// still works offline, and so a screen can fall back to what it already knows when
// the account cannot be read (never a zero that is not true).
//
// Reading:  Worker (account) -> this device's records -> the older Firestore records.
// Writing:  a finished lesson is posted to the account. A send that fails stays queued
//           for that account only, so one learner's pending work never reaches another.
// Moving:   progress this device (or the old Firestore path) already had is copied into
//           the account once per account, so nothing a child finished is lost.

export const LANGUAGES = ["python", "javascript", "cpp", "java"];
export const ENDPOINT = "https://codequest.mariam2009m44.workers.dev";

// Resolved from this module's own URL so the copy under a sub-path (GitHub Pages)
// reads the same files as the root copy (Vercel).
const PACKS_URL = new URL("../learning-studio/units.json", import.meta.url).href;
const VERSION_URL = new URL("../learning-studio/curriculum-version.json", import.meta.url).href;
const MIGRATED_PREFIX = "cq_acct_migrated_v1_";
const QUEUE_PREFIX = "cq_acct_queue_v1_";
const MAX_QUEUE = 40;
const READ_TIMEOUT_MS = 8000;

let packsPromise = null;
let versionPromise = null;

export function loadPacks() {
  if (!packsPromise) {
    packsPromise = fetch(PACKS_URL, { cache: "no-store" })
      .then(r => (r.ok ? r.json() : []))
      .catch(() => []);
  }
  return packsPromise;
}

export function loadCurriculumVersion() {
  if (!versionPromise) {
    versionPromise = fetch(VERSION_URL, { cache: "no-store" })
      .then(r => (r.ok ? r.json() : null))
      .then(d => (d && typeof d.version === "string" && d.version ? d.version : "v1"))
      .catch(() => "v1");
  }
  return versionPromise;
}

// The account a Firebase ID token was issued for, when the token says so.
export function tokenOwner(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return null;
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.user_id || payload.sub || null;
  } catch {
    return null;
  }
}

// A token may only be used for the account it was issued to. A token that does not name
// its account is left to the Worker, which verifies it itself.
export function tokenBelongsTo(uid, token) {
  if (!uid || !token) return false;
  const owner = tokenOwner(token);
  return !owner || owner === uid;
}

// A token for the account this record belongs to, or null. Checked before and after
// the async token call, and against the token's own account, so a sign-in change
// mid-read never mixes two accounts.
export async function idTokenFor(uid) {
  if (!uid) return null;
  try {
    const { auth } = await import("../js/firebase-config.js");
    if (auth.currentUser?.uid !== uid) return null;
    const token = await auth.currentUser.getIdToken();
    if (auth.currentUser?.uid !== uid) return null;
    if (!tokenBelongsTo(uid, token)) return null;
    return token || null;
  } catch {
    return null;
  }
}

function withTimeout(promise, ms) {
  let timer;
  const guard = new Promise(resolve => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

// The account's record: finished lessons, passed unit exams and the wallet.
// ok:false means "not known", never "nothing finished".
export async function readAccountState({ uid, token: givenToken, fetchFn = (u, o) => fetch(u, o), endpoint = ENDPOINT, timeoutMs = READ_TIMEOUT_MS } = {}) {
  const token = givenToken || await idTokenFor(uid);
  if (!token) return { ok: false, reason: "no-token" };
  if (!tokenBelongsTo(uid, token)) return { ok: false, reason: "wrong-account" };
  try {
    const r = await withTimeout(
      Promise.resolve(fetchFn(endpoint + "/api/progress/get", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: "{}",
        cache: "no-store"
      })).catch(() => null),
      timeoutMs
    );
    if (!r || !r.ok) return { ok: false, reason: r ? "http-" + r.status : "network" };
    const data = await r.json().catch(() => null);
    if (!data || data.success !== true) return { ok: false, reason: "bad-body" };
    const lessons = data.lessons && typeof data.lessons === "object" ? data.lessons : {};
    const exams = data.exams && typeof data.exams === "object" ? data.exams : {};
    const w = data.wallet || {};
    const wallet = Number.isSafeInteger(w.xp) && Number.isSafeInteger(w.stars)
      ? { known: true, xp: w.xp, stars: w.stars, level: Number.isSafeInteger(w.level) ? w.level : Math.floor(w.xp / 100) + 1 }
      : { known: false };
    return { ok: true, lessons, exams, wallet };
  } catch {
    return { ok: false, reason: "network" };
  }
}

// lessonId <-> chapter/lesson. The studio units are the map's chapters one to one:
// unit = chapter + 1, index = lesson.
export function lessonIdFor({ language, chapter, lesson }, packs) {
  const pack = (packs || []).find(p => p && p.language === language && Number(p.unit) === Number(chapter) + 1);
  const item = pack && Array.isArray(pack.lessons) ? pack.lessons[Number(lesson)] : null;
  return item && typeof item.id === "string" ? item.id : null;
}

export function accountLessonRecords({ lessons, packs }) {
  const out = [];
  if (!lessons || typeof lessons !== "object") return out;
  for (const pack of packs || []) {
    if (!pack || !pack.language || !Array.isArray(pack.lessons)) continue;
    pack.lessons.forEach((item, index) => {
      if (!item || typeof item.id !== "string" || !lessons[item.id]) return;
      out.push({
        language: pack.language,
        chapter: Number(pack.unit) - 1,
        lesson: index,
        lessonId: item.id,
        completed: true,
        source: "account",
        recordedAt: lessons[item.id].recordedAt || null
      });
    });
  }
  return out;
}

// Unit exams the account has passed, as chapter indexes per language.
export function accountExamUnits({ exams }) {
  const out = {};
  for (const language of LANGUAGES) out[language] = new Set();
  if (!exams || typeof exams !== "object") return out;
  for (const [key, value] of Object.entries(exams)) {
    if (!value || value.passed !== true) continue;
    const match = /^(.+)-(\d+)$/.exec(key);
    if (!match || !out[match[1]]) continue;
    out[match[1]].add(Number(match[2]));
  }
  return out;
}

function readJSON(storage, key, fallback) {
  try {
    const value = JSON.parse(storage.getItem(key) || "null");
    return value === null || value === undefined ? fallback : value;
  } catch {
    return fallback;
  }
}

// Everything this device recorded, in the shapes the lesson pages have used.
export function deviceRecords({ uid, storage = localStorage } = {}) {
  const out = [];
  const push = (language, chapter, lesson, extra) => {
    if (!Number.isSafeInteger(chapter) || chapter < 0) return;
    if (!Number.isSafeInteger(lesson) || lesson < 0) return;
    out.push({ language, chapter, lesson, completed: true, source: "device", ...extra });
  };

  for (const language of LANGUAGES) {
    const generic = readJSON(storage, "codequest_lesson_progress_" + (uid || "anon") + "_" + language, []);
    if (Array.isArray(generic)) {
      for (const item of generic) {
        if (item?.completed !== true) continue;
        push(language, Number(item.chapter), Number(item.lesson), { deviceId: item.id || null });
      }
    }
  }

  const pythonKeys = readJSON(storage, "codequest_" + (uid || "anon") + "_cody_python_completed_lessons", []);
  if (Array.isArray(pythonKeys)) {
    for (const key of pythonKeys) {
      const match = /^(\d+)_(\d+)$/.exec(String(key));
      if (match) push("python", Number(match[1]) - 1, Number(match[2]));
    }
  }

  const java = readJSON(storage, "cody_java_progress_" + (uid || "anon"), {});
  if (java && typeof java === "object" && !Array.isArray(java)) {
    for (const [lessonId, item] of Object.entries(java)) {
      const match = /^java-(\d+)-(\d+)$/.exec(lessonId);
      if (match && item?.completed === true) push("java", Number(match[1]) - 1, Number(match[2]) - 1);
    }
    if (Array.isArray(java.completed)) {
      for (const chapter of java.completed) {
        push("java", Number(chapter) - 1, 0);
        push("java", Number(chapter) - 1, 1);
      }
    }
  }

  return out;
}

// Does one stored record describe this station? The record must belong to the same track:
// C++ lesson 5 and Python chapter 1's unit exam are both "chapter 0, lesson 4".
export function recordMatchesStation(record, { language, chapter, lesson, lessonId, legacyKey }) {
  if (!record || record.completed !== true) return false;
  if (record.language && record.language !== language) return false;
  const recordChapter = Number(record.chapter);
  const recordLesson = Number(record.lesson);
  if (Number.isInteger(recordChapter) && Number.isInteger(recordLesson) && recordChapter === chapter && recordLesson === lesson) return true;
  if (lessonId && String(record.lessonId || record.id || "") === lessonId) return true;
  return String(record.id || "") === legacyKey;
}

// One record per station, account first so its record wins.
export function mergeRecords(lists) {
  const seen = new Map();
  for (const list of lists) {
    for (const item of list || []) {
      if (!item || item.completed !== true) continue;
      const key = item.language + ":" + item.chapter + ":" + item.lesson;
      const previous = seen.get(key);
      if (!previous || previous.source === "device") seen.set(key, item);
    }
  }
  return [...seen.values()];
}

// The unit exam is the node after a unit's studio lessons (Python: lesson 5 of each chapter).
// One rule for every screen, so the map and the dashboard name the same station "exam".
export function examNodeIndex({ language, chapters, packs, chapterIndex }) {
  const pack = (packs || []).find(p => p && p.language === language && Number(p.unit) === chapterIndex + 1);
  const lessonCount = pack && Array.isArray(pack.lessons) ? pack.lessons.length : 0;
  const chapter = (chapters || [])[chapterIndex];
  const nodes = Array.isArray(chapter?.lessons) ? chapter.lessons : [];
  const last = nodes.length;
  const title = String(nodes[lessonCount]?.title || "");
  return lessonCount && last === lessonCount + 1 && /^(امتحان|الامتحان)/.test(title) ? lessonCount : -1;
}

// The map's station list for a track: the curriculum's lessons plus the unit exam that
// closes a unit, when that unit has a studio exam. Idempotent, so a page whose chapters
// already carry the exam node (the Python map) keeps exactly what it has.
// The Python map is the track that shows its unit exam as a station; the other tracks
// show lessons only. Keeping that here means every screen counts the same stations.
export const EXAM_STATION_LANGUAGES = new Set(["python"]);

export function stationChapters({ language, chapters, packs }) {
  if (!EXAM_STATION_LANGUAGES.has(language)) return chapters || [];
  return (chapters || []).map((chapter, ci) => {
    const lessons = Array.isArray(chapter?.lessons) ? chapter.lessons : [];
    if (examNodeIndex({ language, chapters, packs, chapterIndex: ci }) > 0) return chapter;
    const pack = (packs || []).find(p => p && p.language === language && Number(p.unit) === ci + 1);
    if (!pack || !Array.isArray(pack.lessons) || !lessons.length) return chapter;
    if (lessons.length !== pack.lessons.length) return chapter;
    return { ...chapter, lessons: [...lessons, { id: "exam-" + language + "-" + (ci + 1), title: "امتحان الوحدة " + (ci + 1), exam: true }] };
  });
}

// A station is a lesson or its unit exam. The map, the dashboard and the progress page
// count this same list so the same account shows the same numbers everywhere.
export function computeTrack({ language, chapters, packs, records, examUnits }) {
  const stations = stationChapters({ language, chapters, packs });
  const done = new Set();
  for (const item of records || []) {
    if (!item || item.completed !== true || item.language !== language) continue;
    done.add(item.chapter + ":" + item.lesson);
  }
  const nodes = [];
  let completed = 0;
  (stations || []).forEach((chapter, ci) => {
    const list = Array.isArray(chapter?.lessons) ? chapter.lessons : [];
    const examIndex = examNodeIndex({ language, chapters: stations, packs, chapterIndex: ci });
    let lessonsDone = 0;
    list.forEach((lesson, li) => {
      const isExam = examIndex === li;
      let isDone;
      if (isExam) {
        const passed = examUnits?.[language]?.has(ci + 1) === true || done.has(ci + ":" + li);
        isDone = lessonsDone === examIndex && passed;
      } else {
        isDone = done.has(ci + ":" + li);
        if (isDone) lessonsDone++;
      }
      if (isDone) completed++;
      nodes.push({ chapter: ci, lesson: li, isExam, done: isDone });
    });
  });
  const total = nodes.length;
  return { completed, total, percent: total ? Math.round((completed / total) * 100) : 0, unknown: total === 0, nodes };
}

// Keeps this device's cache in step with the account, so a page that reads the cache
// offline (and the studio's "continue from here") sees the same stations.
export function mirrorAccountLessons({ uid, storage = localStorage, records } = {}) {
  if (!uid) return 0;
  const byLanguage = new Map();
  for (const item of records || []) {
    if (!item || item.completed !== true) continue;
    if (!byLanguage.has(item.language)) byLanguage.set(item.language, []);
    byLanguage.get(item.language).push(item);
  }
  let added = 0;
  for (const [language, items] of byLanguage) {
    const key = "codequest_lesson_progress_" + uid + "_" + language;
    const list = readJSON(storage, key, []);
    const recordsList = Array.isArray(list) ? list : [];
    for (const item of items) {
      if (recordsList.some(x => x && x.completed === true && Number(x.chapter) === item.chapter && Number(x.lesson) === item.lesson)) continue;
      recordsList.push({ id: "account-" + language + "-" + (item.chapter + 1) + "-" + item.lesson, chapter: item.chapter, lesson: item.lesson, completed: true, source: "account-cache" });
      added++;
    }
    try { storage.setItem(key, JSON.stringify(recordsList)); } catch {}
  }
  return added;
}

function queueKey(uid) { return QUEUE_PREFIX + (uid || "anon"); }

export function readQueue(uid, storage = localStorage) {
  const list = readJSON(storage, queueKey(uid), []);
  return Array.isArray(list) ? list.filter(x => x && typeof x.lessonId === "string" && typeof x.language === "string") : [];
}

function writeQueue(uid, storage, list) {
  try {
    storage.setItem(queueKey(uid), JSON.stringify(list.slice(-MAX_QUEUE)));
    return true;
  } catch {
    return false;
  }
}

async function postLesson({ uid, payload, token: givenToken, fetchFn = (u, o) => fetch(u, o), endpoint = ENDPOINT }) {
  const token = givenToken || await idTokenFor(uid);
  if (!token) return { ok: false, retry: true, reason: "no-token" };
  // Another account's token never carries this account's record; the lesson waits for the
  // right account instead of being written to the wrong one.
  if (!tokenBelongsTo(uid, token)) return { ok: false, retry: true, reason: "wrong-account" };
  try {
    const r = await fetchFn(endpoint + "/api/progress/lesson", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(payload)
    });
    if (r.ok) {
      const data = await r.json().catch(() => ({}));
      return { ok: data?.success === true, retry: data?.success !== true };
    }
    return { ok: false, retry: r.status >= 500 || r.status === 429, status: r.status };
  } catch {
    return { ok: false, retry: true, reason: "network" };
  }
}

function enqueue(uid, storage, payload) {
  const list = readQueue(uid, storage);
  if (list.some(x => x.language === payload.language && x.lessonId === payload.lessonId)) return;
  list.push({ language: payload.language, lessonId: payload.lessonId, version: payload.version });
  writeQueue(uid, storage, list);
}

export async function flushQueue({ uid, storage = localStorage, fetchFn, endpoint, token } = {}) {
  const list = readQueue(uid, storage);
  if (!list.length) return { pending: 0, sent: 0 };
  const keep = [];
  let sent = 0;
  for (const item of list) {
    const r = await postLesson({ uid, payload: item, fetchFn, endpoint, token });
    if (r.ok) { sent++; continue; }
    keep.push(item);
    if (r.retry) break;
  }
  writeQueue(uid, storage, keep);
  return { pending: keep.length, sent };
}

// Records one finished lesson on the account. The device copy is written by the caller
// (the map still reads it offline); this is the account record.
export async function recordLessonOnAccount({ uid, language, chapter, lesson, lessonId, version, storage = localStorage, fetchFn, endpoint, token, packs: givenPacks } = {}) {
  if (!uid) return { ok: false, reason: "no-account" };
  const packs = givenPacks || await loadPacks();
  const id = lessonId || lessonIdFor({ language, chapter, lesson }, packs);
  if (!id) return { ok: false, reason: "unknown-lesson" };
  const payload = { language, lessonId: id, version: version || await loadCurriculumVersion() };
  const r = await postLesson({ uid, payload, fetchFn, endpoint, token });
  if (r.ok) {
    const queue = readQueue(uid, storage).filter(x => !(x.language === language && x.lessonId === id));
    writeQueue(uid, storage, queue);
    return { ok: true, lessonId: id };
  }
  if (r.retry) enqueue(uid, storage, payload);
  return { ok: false, lessonId: id, retry: r.retry === true, status: r.status, reason: r.reason };
}

function migrated(uid, storage) {
  try { return storage.getItem(MIGRATED_PREFIX + uid) === "1"; } catch { return true; }
}

function markMigrated(uid, storage) {
  try { storage.setItem(MIGRATED_PREFIX + uid, "1"); return true; } catch { return false; }
}

// Older saves lived in Firestore under users/<uid>/lessonProgress. Read them once so
// they can move into the account instead of being stranded there.
async function legacyFirestoreRecords(uid) {
  const out = [];
  try {
    const { getLessonProgress } = await import("../js/auth.js");
    for (const language of LANGUAGES) {
      let records = [];
      try { records = await getLessonProgress(language); } catch { records = []; }
      for (const item of records) {
        if (!item || item.completed !== true) continue;
        // The old reader is asked per language; a record that names another track is not ours.
        if (item.language && item.language !== language) continue;
        out.push({ language, chapter: Number(item.chapter), lesson: Number(item.lesson), completed: true, source: "legacy" });
      }
    }
  } catch {
    return out;
  }
  return out;
}

// Copies what this device and the old Firestore path already had into the account, once.
// A run that could not finish leaves the flag unset so the next visit tries again.
export async function migrateToAccount({ uid, storage = localStorage, fetchFn, endpoint, token, packs: givenPacks, version: givenVersion, legacy } = {}) {
  if (!uid) return { ok: false, reason: "no-account", imported: 0 };

  // A lesson a page could not send last time goes now, on whichever screen is open.
  let flushed = { pending: 0, sent: 0 };
  try {
    flushed = await flushQueue({ uid, storage, fetchFn, endpoint, token });
  } catch {
    flushed = { pending: readQueue(uid, storage).length, sent: 0 };
  }

  if (migrated(uid, storage)) return { ok: true, already: true, imported: 0, flushed };
  const packs = givenPacks || await loadPacks();
  const version = givenVersion || await loadCurriculumVersion();
  const records = mergeRecords([deviceRecords({ uid, storage }), legacy || await legacyFirestoreRecords(uid)]);
  let imported = 0;
  let failed = 0;
  for (const item of records) {
    const id = lessonIdFor(item, packs);
    if (!id) continue;
    const r = await postLesson({ uid, payload: { language: item.language, lessonId: id, version }, fetchFn, endpoint, token });
    if (r.ok) imported++;
    else {
      failed++;
      if (r.retry) enqueue(uid, storage, { language: item.language, lessonId: id, version });
      if (r.retry) break;
    }
  }
  if (!failed) markMigrated(uid, storage);
  return { ok: failed === 0, imported, failed, flushed };
}

// What every screen calls: the account's record, this device's cache and the exam passes,
// in one shape. A failed account read is reported, never hidden as zero.
export async function loadAccountProgress({ uid, storage = localStorage, token, fetchFn, packs: givenPacks, timeoutMs } = {}) {
  const packs = givenPacks || await loadPacks();
  if (!uid) return { ok: false, reason: "no-account", packs, records: [], deviceRecords: [], examUnits: accountExamUnits({}), wallet: { known: false } };
  const state = await readAccountState({ uid, token, fetchFn, timeoutMs });
  const device = deviceRecords({ uid, storage });
  const accountRecords = state.ok ? accountLessonRecords({ lessons: state.lessons, packs }) : [];
  return {
    ok: state.ok,
    reason: state.reason || null,
    packs,
    records: mergeRecords([accountRecords, device]),
    accountRecords,
    deviceRecords: device,
    examUnits: accountExamUnits({ exams: state.ok ? state.exams : null }),
    wallet: state.ok ? state.wallet : { known: false }
  };
}
