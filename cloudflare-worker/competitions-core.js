// Pure logic for the competitions board (free Worker path, no I/O).
// A contest is information only: no eligibility promises, no partnership claims. Entries are DRAFT until the admin approves them.
export const CONTEST_CAP = 200;
export const SOURCE_CAP = 30;
export const TRACKS = ["python", "javascript", "cpp", "java", "web"];
export const LEVELS = ["all", "beginner", "basic", "intermediate"];
export const COSTS = ["free", "paid", "unknown"];
export const ENDORSEMENTS = ["ministry", "other", "unconfirmed"];
const STATUSES = ["draft", "approved", "archived"];
const str = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function validDay(s) { if (!DAY.test(s)) return false; const d = new Date(s + "T00:00:00Z"); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; }
export function httpsUrl(u) {
  try { const x = new URL(String(u || "")); if (x.protocol !== "https:" || x.username || x.password || !x.hostname.includes(".")) return ""; return x.toString().slice(0, 500); } catch { return ""; }
}
// A link is shown only when it is https. No phones or emails in text fields (child-safety rule).
const CONTACT = /(\+?\d[\d\s-]{7,}\d|[\w.+-]+@[\w-]+\.[\w.]+)/;
export function validateContest(d) {
  d = d && typeof d === "object" && !Array.isArray(d) ? d : {};
  const v = {
    title: str(d.title, 120), organizer: str(d.organizer, 120), summary: str(d.summary, 600), sourceUrl: httpsUrl(d.sourceUrl),
    tracks: Array.isArray(d.tracks) ? [...new Set(d.tracks.map(String))] : [], level: str(d.level, 20),
    requires: Array.isArray(d.requires) ? d.requires.slice(0, 5).map(r => ({ track: str(r && r.track, 20), minDone: Number(r && r.minDone) })) : [],
    prepNote: str(d.prepNote, 300), ageNote: str(d.ageNote, 160), opensAt: str(d.opensAt, 10), closesAt: str(d.closesAt, 10), verifiedAt: str(d.verifiedAt, 10),
    edition: str(d.edition, 80), rules: str(d.rules, 600), eligibility: str(d.eligibility, 300), registration: str(d.registration, 300), prizes: str(d.prizes, 400),
    cost: str(d.cost, 10) || "unknown", endorsement: str(d.endorsement, 12) || "unconfirmed", endorsementNote: str(d.endorsementNote, 200)
  };
  if (!v.title || !v.organizer || !v.sourceUrl) return { ok: false, reason: "invalid" };
  if (v.tracks.length < 1 || v.tracks.length > 5 || v.tracks.some(t => !TRACKS.includes(t))) return { ok: false, reason: "invalid_tracks" };
  if (!COSTS.includes(v.cost) || !ENDORSEMENTS.includes(v.endorsement)) return { ok: false, reason: "invalid_flags" };
  if (!LEVELS.includes(v.level)) return { ok: false, reason: "invalid_level" };
  if (v.requires.some(r => !TRACKS.includes(r.track) || !Number.isInteger(r.minDone) || r.minDone < 0 || r.minDone > 200)) return { ok: false, reason: "invalid_requires" };
  if (v.opensAt && !validDay(v.opensAt)) return { ok: false, reason: "invalid_date" };
  if (!validDay(v.closesAt)) return { ok: false, reason: "invalid_date" };
  if (v.opensAt && v.opensAt > v.closesAt) return { ok: false, reason: "invalid_date" };
  // Every entry must carry the date someone last checked it against the official page (not in the future).
  if (!validDay(v.verifiedAt) || v.verifiedAt > new Date().toISOString().slice(0, 10)) return { ok: false, reason: "verified_required" };
  if ([v.title, v.organizer, v.summary, v.prepNote, v.ageNote, v.endorsementNote, v.edition, v.rules, v.eligibility, v.registration, v.prizes].some(t => CONTACT.test(t))) return { ok: false, reason: "no_contact_details" };
  return { ok: true, value: v };
}
// Computed from dates only: soon / open / closed.
export function phase(c, today) {
  if (c.closesAt < today) return "closed";
  if (c.opensAt && c.opensAt > today) return "soon";
  return "open";
}
export function saveContest(store, id, value, origin, now) {
  const ex = value.id && store[value.id];
  if (!ex && Object.keys(store).length >= CONTEST_CAP) return { ok: false, status: 409, reason: "limit" };
  const rec = ex ? { ...ex, ...value, updatedAt: now } : { ...value, id, status: "draft", origin, createdAt: now, updatedAt: now };
  delete rec.value;
  store[rec.id] = rec; return { ok: true, contest: rec };
}
export function reviewContest(store, id, decision, now) {
  const c = store[id]; if (!c) return { ok: false, status: 404, reason: "not_found" };
  if (decision === "delete") { delete store[id]; return { ok: true }; }
  if (decision === "approve") { c.status = "approved"; c.approvedAt = now; }
  else if (decision === "archive") c.status = "archived";
  else if (decision === "draft") c.status = "draft";
  else return { ok: false, status: 400, reason: "invalid" };
  c.updatedAt = now; return { ok: true, contest: c };
}
// Public list: approved entries only; closed ones disappear 30 days after closing.
export function listPublic(store, today) {
  const cut = new Date(new Date(today + "T00:00:00Z").getTime() - 30 * 864e5).toISOString().slice(0, 10);
  return Object.values(store).filter(c => c.status === "approved" && c.closesAt >= cut)
    .map(c => ({ id: c.id, title: c.title, organizer: c.organizer, summary: c.summary, sourceUrl: c.sourceUrl, tracks: c.tracks, level: c.level, requires: c.requires, prepNote: c.prepNote, ageNote: c.ageNote, opensAt: c.opensAt, closesAt: c.closesAt, verifiedAt: c.verifiedAt, cost: c.cost || "unknown", endorsement: c.endorsement || "unconfirmed", endorsementNote: c.endorsementNote || "", edition: c.edition || "", rules: c.rules || "", eligibility: c.eligibility || "", registration: c.registration || "", prizes: c.prizes || "", phase: phase(c, today) }))
    .sort((a, b) => ({ open: 0, soon: 1, closed: 2 })[a.phase] - ({ open: 0, soon: 1, closed: 2 })[b.phase] || a.closesAt.localeCompare(b.closesAt));
}
export function listAdmin(store, today) {
  return Object.values(store).map(c => ({ ...c, phase: phase(c, today) })).sort((a, b) => (a.status === "draft" ? 0 : 1) - (b.status === "draft" ? 0 : 1) || b.updatedAt - a.updatedAt);
}
// Matching uses real completed lessons only (never age). done = { python: n, ... }.
// ready: every requirement met. Otherwise returns what is missing so the page can say "learn X first".
export function match(contest, done) {
  done = done || {};
  const missing = contest.requires.filter(r => (Number(done[r.track]) || 0) < r.minDone).map(r => ({ track: r.track, need: r.minDone - (Number(done[r.track]) || 0) }));
  return { ready: missing.length === 0, missing };
}
export function validateSource(d) {
  d = d && typeof d === "object" && !Array.isArray(d) ? d : {};
  const v = { name: str(d.name, 80), url: httpsUrl(d.url), enabled: d.enabled !== false };
  if (!v.name || !v.url) return { ok: false, reason: "invalid" };
  return { ok: true, value: v };
}
export function saveSource(store, id, value, now) {
  const ex = value.id && store[value.id];
  if (!ex && Object.keys(store).length >= SOURCE_CAP) return { ok: false, status: 409, reason: "limit" };
  const rec = ex ? { ...ex, name: value.name, url: value.url, enabled: value.enabled, updatedAt: now } : { id, name: value.name, url: value.url, enabled: value.enabled, lastCheck: 0, lastResult: "never", createdAt: now, updatedAt: now };
  store[rec.id] = rec; return { ok: true, source: rec };
}
export function deleteSource(store, id) { if (!store[id]) return { ok: false, status: 404, reason: "not_found" }; delete store[id]; return { ok: true }; }

// Official feed: the Codeforces public API gives exact start and length. Only ICPC-named contests are taken (proposed filter, change here). They are saved as DRAFTS and never publish by themselves.
export const CF_FILTER = /\bICPC\b/i;
const dmy = ms => { const [y, m, d] = dayOf(ms).split("-"); return Number(d) + "/" + Number(m) + "/" + y; };
const dayOf = ms => new Date(ms).toISOString().slice(0, 10);
export function draftsFromCodeforces(api, nowMs) {
  if (!api || api.status !== "OK" || !Array.isArray(api.result)) return [];
  const today = dayOf(nowMs), out = [];
  for (const r of api.result) {
    if (!r || !Number.isInteger(r.id) || typeof r.name !== "string" || !CF_FILTER.test(r.name)) continue;
    if (r.phase !== "BEFORE" && r.phase !== "CODING") continue;
    if (!Number.isFinite(r.startTimeSeconds) || !Number.isFinite(r.durationSeconds) || r.durationSeconds <= 0) continue;
    const start = r.startTimeSeconds * 1000, end = start + r.durationSeconds * 1000 - 1000;
    out.push({ key: "cf-" + r.id, value: {
      title: r.name.slice(0, 120), organizer: "ICPC عبر منصة Codeforces", sourceUrl: "https://codeforces.com/contest/" + r.id,
      summary: "مسابقة برمجة عبر الإنترنت. تبدأ " + dmy(start) + " وتنتهي " + dmy(end) + " بالتوقيت العالمي، حسب واجهة Codeforces الرسمية.",
      tracks: ["cpp", "java", "python"], level: "intermediate", requires: [], prepNote: "", ageNote: "غير مذكور في المصدر الرسمي", opensAt: dayOf(start), closesAt: dayOf(end), verifiedAt: today,
      cost: "unknown", endorsement: "unconfirmed", endorsementNote: "مسابقة دولية. الرسوم والاعتماد غير مذكورين في الواجهة الرسمية.",
      edition: "", rules: "", eligibility: "غير مذكور في المصدر الرسمي", registration: "من صفحة المسابقة على Codeforces.", prizes: ""
    } });
  }
  return out;
}
// Upsert drafts. An existing entry keeps its status (approved or archived by the admin); only its dates and title follow the feed.
export function syncDrafts(store, items, now) {
  let added = 0, updated = 0;
  for (const { key, value } of items) {
    const v = validateContest(value); if (!v.ok) continue;
    const ex = store[key];
    if (ex) { if (ex.closesAt !== v.value.closesAt || ex.opensAt !== v.value.opensAt || ex.title !== v.value.title) { Object.assign(ex, { title: v.value.title, opensAt: v.value.opensAt, closesAt: v.value.closesAt, verifiedAt: v.value.verifiedAt, updatedAt: now }); updated++; } continue; }
    if (Object.keys(store).length >= CONTEST_CAP) break;
    store[key] = { ...v.value, id: key, status: "draft", origin: "codeforces-api", createdAt: now, updatedAt: now }; added++;
  }
  return { added, updated };
}
