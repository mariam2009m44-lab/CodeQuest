// Aggregate platform counters. Counters only: no names, emails, account ids or per-person history are stored.
// Distinct daily active accounts are counted with a one-way hash that is kept for the current day only, then deleted.
export const KEEP_DAYS = 90, MAX_KEYS = 60, MAX_ACCOUNTS = 5000, MAX_LESSONS_PER_ACCOUNT = 999;
export const KINDS = ["visit", "lesson", "game", "page"];
const NAME = /^[a-z0-9_-]{1,40}$/;
export const emptyMetrics = () => ({ days: {}, hashes: { day: "", list: [] }, acc: {}, capped: false });
const emptyDay = () => ({ active: 0, newDevices: 0, visits: 0, joined: 0, lessons: {}, games: {}, pages: {} });
async function sha(text) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("").slice(0, 24); }
function bump(map, name) { if (!NAME.test(name)) return; if (!(name in map) && Object.keys(map).length >= MAX_KEYS) return; map[name] = (map[name] || 0) + 1; }
export function dayKey(ms) { return new Date(ms).toISOString().slice(0, 10); }
export async function recordPing(m, uid, input, nowMs) {
  const kind = input && input.kind;
  if (!KINDS.includes(kind) || typeof uid !== "string" || !uid) return { ok: false, reason: "invalid" };
  const today = dayKey(nowMs);
  if (m.hashes.day !== today) m.hashes = { day: today, list: [] };
  const d = m.days[today] || (m.days[today] = emptyDay());
  const h = await sha(uid + "|" + today);
  if (!m.hashes.list.includes(h)) { if (m.hashes.list.length < 20000) m.hashes.list.push(h); d.active += 1; }
  // All-time counters: one-way account hash (never the id) -> number of lesson completions. Capped, no names or emails.
  m.acc = m.acc || {}; const ah = (await sha("acc|" + uid)).slice(0, 12);
  if (!(ah in m.acc)) { if (Object.keys(m.acc).length < MAX_ACCOUNTS) { m.acc[ah] = 0; d.joined = (d.joined || 0) + 1; } else m.capped = true; }
  if (kind === "lesson" && ah in m.acc && m.acc[ah] < MAX_LESSONS_PER_ACCOUNT) m.acc[ah] += 1;
  if (kind === "visit") { d.visits += 1; if (input.newDevice === true) d.newDevices += 1; }
  else if (kind === "lesson") bump(d.lessons, String(input.name || ""));
  else if (kind === "game") bump(d.games, String(input.name || ""));
  else bump(d.pages, String(input.name || ""));
  const keys = Object.keys(m.days).sort();
  while (keys.length > KEEP_DAYS) delete m.days[keys.shift()];
  return { ok: true };
}
export function readMetrics(m, nowMs, span = 30) {
  const out = [];
  for (let i = span - 1; i >= 0; i--) { const k = dayKey(nowMs - i * 864e5); out.push({ day: k, ...(m.days[k] || emptyDay()) }); }
  const top = f => { const t = {}; out.forEach(d => Object.entries(d[f]).forEach(([k, v]) => { t[k] = (t[k] || 0) + v; })); return Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => ({ name, count })); };
  const first = Object.keys(m.days).sort()[0] || "";
  const acc = Object.values(m.acc || {}), bucket = [["0", 0, 0], ["1-3", 1, 3], ["4-10", 4, 10], ["11+", 11, 1e9]];
  const hist = bucket.map(([label, lo, hi]) => ({ label, count: acc.filter(n => n >= lo && n <= hi).length }));
  return { since: first, total: acc.length, capped: !!m.capped, maxAccounts: MAX_ACCOUNTS, hist, days: out, topLessons: top("lessons"), topGames: top("games"), topPages: top("pages") };
}

// Owner-only roster: display name, last sign-in day and (from the account counter) lessons completed. Keyed by a one-way hash, never by uid.
// No email, phone, link or other contact detail is kept: a name that looks like one is dropped.
export const MAX_PEOPLE = 5000;
export function cleanName(v) {
  const t = String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!t || /@|https?:|www\.|\.[a-z]{2,}\b|\d{6,}|\+\d/i.test(t)) return "";
  return t;
}
export async function accHash(uid) { return (await sha("acc|" + uid)).slice(0, 12); }
export async function recordPerson(people, uid, name, nowMs) {
  if (typeof uid !== "string" || !uid) return false;
  const h = await accHash(uid), n = cleanName(name);
  if (!(h in people) && Object.keys(people).length >= MAX_PEOPLE) return false;
  const old = people[h] || {};
  people[h] = { n: n || old.n || "", t: nowMs };
  return true;
}
export function readPeople(people, m, limit = 300) {
  const acc = (m && m.acc) || {};
  const rows = Object.entries(people || {}).map(([h, p]) => ({ name: p.n || "", last: dayKey(p.t), t: p.t, lessons: acc[h] || 0 }));
  rows.sort((a, b) => b.t - a.t);
  return { total: rows.length, items: rows.slice(0, limit).map(({ name, last, lessons }) => ({ name, last, lessons })) };
}
