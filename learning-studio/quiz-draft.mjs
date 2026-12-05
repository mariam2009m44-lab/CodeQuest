// Per-question draft for a unit quiz: which option was picked and what code was typed, kept on this device for this
// account so a reload or a closed tab never loses work already done. It is never used for scoring: the exam result
// still comes from the answers the page computes now, and the server records what it verified itself.
export const QUIZ_DRAFT_PREFIX = 'cq_quiz_draft_v1:';
export function draftKey(uid, lang, unit) { return QUIZ_DRAFT_PREFIX + (uid || 'anon') + ':' + lang + ':' + unit; }
export function readDraft(storage, key) {
  try { const r = JSON.parse(storage.getItem(key) || 'null'); return r && typeof r === 'object' && !Array.isArray(r) ? r : {}; } catch { return {}; }
}
export function writeDraft(storage, key, index, value) {
  const all = readDraft(storage, key); all[index] = value;
  try { storage.setItem(key, JSON.stringify(all)); return true; } catch { return false; }
}
export function clearDraft(storage, key) { try { storage.removeItem(key); return true; } catch { return false; } }
