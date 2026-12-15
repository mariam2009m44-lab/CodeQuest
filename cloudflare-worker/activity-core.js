// Learner activity timeline: a small, capped ring of events per account, kept 90 days.
// Only the event kind, the page name and the time are stored: no names, emails, links or answers.
export const KINDS = ["signin", "signout", "page", "lesson_start", "lesson_done", "game", "project", "quiz", "exam", "certificate"];
export const KEEP_DAYS = 90, MAX_PER_DAY = 200, PAGE_MAX = 40;
// A very busy account can pile up far more events than the console will ever page through, so the
// whole ring is capped as well and the oldest days go first. 6000 events is about 310 KB of JSON.
export const MAX_EVENTS = 6000;
const PAGE_OK = /^[a-z0-9][a-z0-9._-]{0,39}$/i;
const dayKey = ms => new Date(ms).toISOString().slice(0, 10);
export const emptyActivity = () => ({ days: {} });
export function recordActivity(state, input, nowMs) {
  const kind = String((input && input.kind) || "");
  if (!KINDS.includes(kind)) return { ok: false, reason: "bad_kind" };
  const page = String((input && input.page) || "").replace(/\.html?$/i, "");
  if (kind === "page" && !PAGE_OK.test(page)) return { ok: false, reason: "bad_page" };
  const day = dayKey(nowMs);
  state.days = state.days || {};
  const list = state.days[day] || (state.days[day] = []);
  // A page open can be retried by the browser (keepalive requests survive navigation), so an identical
  // event inside five seconds is the same action, not a second one.
  const last = list[list.length - 1];
  if (last && last.k === kind && (last.p || "") === (PAGE_OK.test(page) ? page.slice(0, PAGE_MAX) : "") && nowMs - last.t < 5000) return { ok: true, day, duplicate: true };
  if (list.length >= MAX_PER_DAY) list.shift();
  list.push({ t: nowMs, k: kind, p: PAGE_OK.test(page) ? page.slice(0, PAGE_MAX) : "" });
  let keys = Object.keys(state.days).sort();
  while (keys.length > KEEP_DAYS) delete state.days[keys.shift()];
  keys = Object.keys(state.days).sort();
  let total = 0;
  for (const k of keys) total += (state.days[k] || []).length;
  while (total > MAX_EVENTS && keys.length > 1) {
    const oldest = keys.shift();
    total -= (state.days[oldest] || []).length;
    delete state.days[oldest];
  }
  return { ok: true, day, count: list.length };
}
export function readActivity(state, nowMs, { day = "", limit = 200 } = {}) {
  state.days = state.days || {};
  const wanted = day || dayKey(nowMs);
  const rows = (state.days[wanted] || []).slice(-Math.max(1, Math.min(500, Number(limit) || 200)));
  const days = Object.keys(state.days).sort().reverse();
  return { ok: true, day: wanted, days, total: (state.days[wanted] || []).length, items: rows.map(r => ({ t: r.t, kind: r.k, page: r.p || "" })) };
}

// Owner-only summaries: the newest event, the newest sign-in and the size of the ring,
// without walking every day the console is not showing.
export function summarizeActivity(state) {
  state.days = state.days || {};
  const days = Object.keys(state.days).sort();
  let last = null, lastSignin = null, events = 0;
  for (const d of days) {
    const list = state.days[d] || [];
    events += list.length;
    for (let i = list.length - 1; i >= 0; i--) {
      if (!last) last = list[i];
      if (!lastSignin && list[i].k === "signin") lastSignin = list[i];
    }
  }
  return {
    lastAt: last ? last.t : 0,
    lastKind: last ? last.k : "",
    lastPage: last ? (last.p || "") : "",
    lastSigninAt: lastSignin ? lastSignin.t : 0,
    events,
    days: days.length
  };
}

// The newest events across every kept day, newest first, capped.
export function readRecent(state, { limit = 60 } = {}) {
  state.days = state.days || {};
  const days = Object.keys(state.days).sort().reverse();
  const items = [];
  const max = Math.max(1, Math.min(200, Number(limit) || 60));
  for (const d of days) {
    const list = state.days[d] || [];
    for (let i = list.length - 1; i >= 0 && items.length < max; i--) items.push({ t: list[i].t, kind: list[i].k, page: list[i].p || "" });
    if (items.length >= max) break;
  }
  return { ok: true, items, days };
}
