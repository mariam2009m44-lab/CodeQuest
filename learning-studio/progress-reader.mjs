// One reader for lesson progress that is kept on the account, shared by every screen.
// The account is read first and this device is the fallback. A failed account read
// returns ok:false so a screen can show "—" instead of a zero that is not true.
import { LESSON_SYNC_ENDPOINT, applyAccountLessons } from './lesson-sync.mjs';

const UNITS_URL = new URL('./units.json', import.meta.url);

async function defaultToken() {
  try {
    const { auth } = await import('../js/firebase-config.js');
    const user = auth.currentUser;
    return user ? await user.getIdToken() : null;
  } catch { return null; }
}

async function loadUnits() {
  try {
    const r = await fetch(UNITS_URL, { cache: 'no-store' });
    return r.ok ? await r.json() : [];
  } catch { return []; }
}

function withTimeout(promise, ms) {
  if (!ms) return promise;
  let timer;
  const guard = new Promise(resolve => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

// Reads the lessons recorded on the signed-in account. Never throws, never guesses.
export async function fetchAccountLessons({ getToken, fetchFn = (u, o) => fetch(u, o), endpoint = LESSON_SYNC_ENDPOINT, timeoutMs = 6000 } = {}) {
  let token = null;
  try { token = await (getToken ? getToken() : defaultToken()); } catch { return { ok: false, lessons: null }; }
  if (!token) return { ok: false, lessons: null };
  try {
    const r = await withTimeout(
      Promise.resolve(fetchFn(endpoint + '/api/progress/get', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: '{}'
      })).catch(() => null),
      timeoutMs
    );
    if (!r || !r.ok) return { ok: false, lessons: null };
    const data = await r.json().catch(() => null);
    if (!data || data.success !== true || typeof data.lessons !== 'object' || !data.lessons) return { ok: false, lessons: null };
    return { ok: true, lessons: data.lessons };
  } catch { return { ok: false, lessons: null }; }
}

// Turns the account's lesson ids into the chapter/lesson records the screens count.
// These records mean "recorded on the account", never "passed": no exam opens from them.
export function accountRecords({ lessons, packs }) {
  const out = [];
  if (!lessons || typeof lessons !== 'object') return out;
  for (const pack of packs || []) {
    if (!pack || !pack.language) continue;
    (pack.lessons || []).forEach((lesson, index) => {
      const record = lessons[lesson.id];
      if (!record) return;
      out.push({
        language: pack.language,
        chapter: Number(pack.unit) - 1,
        lesson: index,
        completed: true,
        source: 'account',
        updatedAt: record.recordedAt || null
      });
    });
  }
  return out;
}

const inflight = new Map();

// Pulls the account's lessons into this device's record once per page load.
// Shared callers wait on the same request instead of sending one each.
export async function hydrateAccountLessons({ uid, storage = localStorage, packs, getToken, fetchFn, endpoint = LESSON_SYNC_ENDPOINT, timeoutMs = 6000 } = {}) {
  if (!uid) return { ok: false, added: 0 };
  const running = inflight.get(uid);
  if (running) return running;
  const job = (async () => {
    const units = packs || await loadUnits();
    const res = await fetchAccountLessons({ getToken, fetchFn, endpoint, timeoutMs });
    if (!res.ok) return { ok: false, added: 0 };
    return { ok: true, added: applyAccountLessons({ uid, storage, lessons: res.lessons, packs: units }) };
  })().catch(() => ({ ok: false, added: 0 }));
  inflight.set(uid, job);
  return job;
}

// Account records for the screens that count them, plus whether the read worked.
export async function readAccountRecords({ packs, getToken, fetchFn, endpoint = LESSON_SYNC_ENDPOINT, timeoutMs = 6000 } = {}) {
  const units = packs || await loadUnits();
  const res = await fetchAccountLessons({ getToken, fetchFn, endpoint, timeoutMs });
  if (!res.ok) return { ok: false, records: [], packs: units };
  return { ok: true, records: accountRecords({ lessons: res.lessons, packs: units }), packs: units };
}
