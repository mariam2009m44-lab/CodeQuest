// Records a finished lesson on the signed-in account through the CodeQuest Worker.
// The Worker verifies the Firebase ID token itself and keeps the record under that uid, so the
// device record stays only as the offline fallback. Nothing here claims an account save until the
// Worker answers success; a failed send is queued for that account only, with bounded retries.
export const LESSON_SYNC_ENDPOINT = 'https://codequest.mariam2009m44.workers.dev';
const PENDING_PREFIX = 'cq_lp_pending_';
const IMPORTED_PREFIX = 'cq_lp_imported_';
const MAX_PENDING = 20;
const MAX_ATTEMPTS = 3;

const key = (prefix, uid) => prefix + (uid || 'anon');

export function buildLessonPayload({ language, lessonId, version }) {
  if (!language || !lessonId) return null;
  return { language: String(language).slice(0, 32), lessonId: String(lessonId).slice(0, 96), version: String(version || 'v1').slice(0, 64) };
}

export function readPending(uid, storage) {
  try {
    const raw = JSON.parse(storage.getItem(key(PENDING_PREFIX, uid)) || '[]');
    return Array.isArray(raw) ? raw.filter(x => x && typeof x.lessonId === 'string' && x.language) : [];
  } catch { return []; }
}

function writePending(uid, storage, list) {
  try { storage.setItem(key(PENDING_PREFIX, uid), JSON.stringify(list.slice(-MAX_PENDING))); return true; } catch { return false; }
}

export function queuePending(uid, storage, item) {
  const list = readPending(uid, storage);
  const at = list.findIndex(x => x.language === item.language && x.lessonId === item.lessonId);
  const attempts = Math.min(MAX_ATTEMPTS, (at >= 0 ? list[at].attempts || 0 : 0) + 1);
  const entry = { language: item.language, lessonId: item.lessonId, version: item.version, attempts };
  if (at >= 0) list[at] = entry; else list.push(entry);
  return writePending(uid, storage, list);
}

export function dropPending(uid, storage, item) {
  const list = readPending(uid, storage).filter(x => !(x.language === item.language && x.lessonId === item.lessonId));
  return writePending(uid, storage, list);
}

export function pendingCount(uid, storage) { return readPending(uid, storage).length; }

export function importedOnce(uid, storage) {
  try { return storage.getItem(key(IMPORTED_PREFIX, uid)) === '1'; } catch { return true; }
}

export function markImported(uid, storage) {
  try { storage.setItem(key(IMPORTED_PREFIX, uid), '1'); return true; } catch { return false; }
}

export async function postLesson({ endpoint = LESSON_SYNC_ENDPOINT, getToken, fetchFn, payload }) {
  if (!payload) return { sent: false, reason: 'no-payload' };
  let token = null;
  try { token = await getToken(); } catch { return { sent: false, reason: 'no-token' }; }
  if (!token) return { sent: false, reason: 'no-token' };
  try {
    const r = await fetchFn(endpoint + '/api/progress/lesson', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(payload)
    });
    if (!r.ok) return { sent: true, ok: false, status: r.status, retryable: r.status >= 500 };
    const d = await r.json().catch(() => ({}));
    return { sent: true, ok: d?.success === true, replay: d?.replay === true };
  } catch { return { sent: false, reason: 'network', retryable: true }; }
}

// Sends one lesson, then retries whatever is still queued for this account (bounded).
export async function syncLesson({ uid, storage, getToken, fetchFn, endpoint = LESSON_SYNC_ENDPOINT, payload }) {
  if (!uid) return { ok: false, reason: 'no-account' };
  const first = await postLesson({ endpoint, getToken, fetchFn, payload });
  if (first.ok) {
    dropPending(uid, storage, payload);
  } else if (first.sent || first.reason === 'network') {
    queuePending(uid, storage, payload);
  }
  const flushed = await flushPending({ uid, storage, getToken, fetchFn, endpoint, skip: payload });
  return { ok: first.ok === true, sent: first.sent === true, status: first.status, pending: flushed.pending };
}

export async function flushPending({ uid, storage, getToken, fetchFn, endpoint = LESSON_SYNC_ENDPOINT, skip = null }) {
  if (!uid) return { pending: 0 };
  const list = readPending(uid, storage).filter(item => !(skip && item.language === skip.language && item.lessonId === skip.lessonId));
  const keep = [];
  for (const item of list) {
    if ((item.attempts || 0) >= MAX_ATTEMPTS) continue;
    const r = await postLesson({ endpoint, getToken, fetchFn, payload: { language: item.language, lessonId: item.lessonId, version: item.version } });
    if (r.ok || (r.sent && !r.retryable)) continue;
    keep.push({ ...item, attempts: Math.min(MAX_ATTEMPTS, (item.attempts || 0) + 1) });
  }
  const skipped = skip ? readPending(uid, storage).filter(item => skip && item.language === skip.language && item.lessonId === skip.lessonId) : [];
  writePending(uid, storage, [...skipped, ...keep]);
  return { pending: pendingCount(uid, storage) };
}

// One-time move of the lessons already finished on this device into the account.
// The records keep their unverified meaning on the server: they only mark progress, never a pass.
export function deviceLessonRecords(uid, storage, language) {
  try {
    const raw = JSON.parse(storage.getItem('codequest_lesson_progress_' + (uid || 'anon') + '_' + language) || '[]');
    return Array.isArray(raw) ? raw.filter(x => x && x.completed === true && Number.isSafeInteger(x.chapter) && Number.isSafeInteger(x.lesson)) : [];
  } catch { return []; }
}

export function lessonIdForRecord(record, packs) {
  const pack = (packs || []).find(p => Number(p.unit) === Number(record.chapter) + 1 && p.language);
  const lesson = pack && pack.lessons && pack.lessons[Number(record.lesson)];
  return lesson ? { language: pack.language, lessonId: lesson.id } : null;
}

export async function importDeviceProgress({ uid, storage, getToken, fetchFn, packs, endpoint = LESSON_SYNC_ENDPOINT, version = 'v1' }) {
  if (!uid) return { imported: 0, reason: 'no-account' };
  if (importedOnce(uid, storage)) return { imported: 0, reason: 'already-imported' };
  const languages = [...new Set((packs || []).map(p => p.language).filter(Boolean))];
  let imported = 0;
  for (const language of languages) {
    for (const record of deviceLessonRecords(uid, storage, language)) {
      const mapped = lessonIdForRecord(record, packs);
      if (!mapped) continue;
      const payload = buildLessonPayload({ language: mapped.language, lessonId: mapped.lessonId, version });
      const r = await postLesson({ endpoint, getToken, fetchFn, payload });
      if (r.ok) imported++;
      else if (r.sent || r.reason === 'network') { queuePending(uid, storage, payload); break; }
    }
  }
  markImported(uid, storage);
  return { imported };
}

// Adds the lessons this account finished on any other device to this device's record.
// Read-only toward the account; a lesson already marked here is left alone. Returns how many nodes were added.
export function applyAccountLessons({ uid, storage, lessons, packs }) {
  if (!uid || !lessons || typeof lessons !== 'object') return 0;
  let added = 0;
  const byLang = new Map();
  for (const p of packs || []) {
    if (!p.language) continue;
    (p.lessons || []).forEach((l, index) => {
      if (!lessons[l.id]) return;
      if (!byLang.has(p.language)) byLang.set(p.language, []);
      byLang.get(p.language).push({ unit: Number(p.unit), index });
    });
  }
  for (const [language, items] of byLang) {
    const key = 'codequest_lesson_progress_' + uid + '_' + language;
    let list = [];
    try { const raw = JSON.parse(storage.getItem(key) || '[]'); list = Array.isArray(raw) ? raw : []; } catch { list = []; }
    for (const it of items) {
      if (list.some(x => x && x.completed === true && x.chapter === it.unit - 1 && x.lesson === it.index)) continue;
      list.push({ id: 'studio-' + language + '-' + it.unit + '-' + it.index, chapter: it.unit - 1, lesson: it.index, completed: true, source: 'account' });
      added++;
    }
    try { storage.setItem(key, JSON.stringify(list)); } catch {}
  }
  return added;
}

// Pulls the lessons this account finished on any device into this device's map record.
// A failed read changes nothing (never a false zero). Returns how many nodes were added.
export async function hydrateFromAccount({ uid, storage, getToken, fetchFn, packs, endpoint = LESSON_SYNC_ENDPOINT }) {
  if (!uid) return { added: 0, ok: false };
  let token = null;
  try { token = await getToken(); } catch { return { added: 0, ok: false }; }
  if (!token) return { added: 0, ok: false };
  let data;
  try {
    const r = await fetchFn(endpoint + '/api/progress/get', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: '{}' });
    if (!r.ok) return { added: 0, ok: false };
    data = await r.json();
  } catch { return { added: 0, ok: false }; }
  if (!data || data.success !== true || typeof data.lessons !== 'object' || !data.lessons) return { added: 0, ok: false };
  return { added: applyAccountLessons({ uid, storage, lessons: data.lessons, packs }), ok: true };
}
