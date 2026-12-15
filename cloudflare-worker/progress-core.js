// Server-side progress rules. Pure functions: no I/O, so they are unit tested.
// The client never sends a score. It sends choices (and, later, server-run code results);
// the server recomputes the score from the trusted curriculum index.
export const MCQ_POINTS = 1, CODE_POINTS = 2, PASS_PERCENT = 50;
export const MAX_CHOICES = 40;

export const LESSON_REWARD = Object.freeze({ xp: 10, stars: 1 });

// The wallet lives with the rest of the server-side progress so one account has
// exactly one balance, and the browser only ever reads it.
export function walletOf(state) {
  const w = (state && state.wallet) || {};
  const xp = Number.isSafeInteger(w.xp) && w.xp >= 0 ? w.xp : 0;
  const stars = Number.isSafeInteger(w.stars) && w.stars >= 0 ? w.stars : 0;
  return { xp, stars, level: Math.floor(xp / 100) + 1 };
}

export function emptyState() { return { lessons: {}, exams: {}, resume: {}, wallet: { xp: 0, stars: 0 } }; }

export const MAX_DRAFT = 20000, DRAFT_RETENTION_MS = 30 * 24 * 3600 * 1000;
export const RESUME_PHASES = ["prediction", "worked", "practice", "explanation", "transfer", "complete"];

// Private resume checkpoint. Never used for scoring, never in public records.
// Conflict handling does not trust device clocks: every accepted write gets a server revision.
// A write built on the latest revision (baseRev) is accepted as is. A write built on an older
// revision is a conflict and is ordered by its time after correcting for the device's clock
// offset (server now minus the device's own sentAt). Skew above 30 days is rejected.
export const MAX_SKEW_MS = 30 * 24 * 3600 * 1000;
export function saveResume(state, index, { language, lessonId, phase, draft, savedAt, sentAt, baseRev }, nowMs) {
  const meta = index.lessons[lessonId];
  if (!meta || meta.language !== language) return { ok: false, reason: "unknown_lesson" };
  if (!RESUME_PHASES.includes(phase)) return { ok: false, reason: "bad_phase" };
  if (draft !== undefined && draft !== null && (typeof draft !== "string" || draft.length > MAX_DRAFT)) return { ok: false, reason: "bad_draft" };
  if (!Number.isInteger(savedAt) || !Number.isInteger(sentAt) || savedAt <= 0 || sentAt <= 0) return { ok: false, reason: "bad_time" };
  if (savedAt > sentAt + 5 * 60 * 1000) return { ok: false, reason: "bad_time" };
  const skew = nowMs - sentAt;
  if (Math.abs(skew) > MAX_SKEW_MS) return { ok: false, reason: "bad_time" };
  if (baseRev !== undefined && baseRev !== null && (!Number.isInteger(baseRev) || baseRev < 0)) return { ok: false, reason: "bad_rev" };
  state.resume = state.resume || {};
  const adj = Math.min(savedAt + skew, nowMs);
  const cur = state.resume[language];
  const sequential = !cur || baseRev === cur.rev;
  if (!sequential && adj <= cur.adj) return { ok: true, stale: true, resume: publicResume(cur, nowMs) };
  state.resume[language] = { lessonId, phase, draft: draft == null ? "" : draft, adj, rev: (cur?.rev ?? 0) + 1, storedAt: nowMs };
  return { ok: true, stale: false, resume: publicResume(state.resume[language], nowMs) };
}

export function publicResume(r, nowMs) {
  const expired = nowMs - r.storedAt > DRAFT_RETENTION_MS;
  return { lessonId: r.lessonId, phase: r.phase, draft: expired ? "" : r.draft, savedAt: r.adj, rev: r.rev };
}

// Drops expired drafts. Returns number removed.
export function purgeExpired(state, nowMs) {
  let n = 0;
  for (const [lang, r] of Object.entries(state.resume || {})) if (nowMs - r.storedAt > DRAFT_RETENTION_MS) { r.draft = ""; n++; }
  return n;
}

export function resumeView(state, nowMs) {
  const out = {};
  for (const [lang, r] of Object.entries(state.resume || {})) out[lang] = publicResume(r, nowMs);
  return out;
}

export function recordLesson(state, index, { language, lessonId, version, now }) {
  const meta = index.lessons[lessonId];
  if (!meta || meta.language !== language) return { ok: false, reason: "unknown_lesson" };
  if (typeof version !== "string" || version.length === 0 || version.length > 64) return { ok: false, reason: "bad_version" };
  const key = lessonId;
  const r = state.resume && state.resume[language];
  if (r && r.lessonId === lessonId) { r.draft = ""; r.phase = "complete"; }
  // Replay is idempotent: the first accepted record for a lesson and version wins.
  if (state.lessons[key] && state.lessons[key].version === version) return { ok: true, replay: true, state };
  // A bare lesson record is self-reported (the browser ran the steps). It is stored for resume only.
  // `at` keeps its original meaning (0 = not server-verified); the server write time is a separate new field.
  state.lessons[key] = { version, verified: false, at: 0 };
  const stamp = Number(now);
  if (Number.isFinite(stamp) && stamp > 0) state.lessons[key].recordedAt = Math.round(stamp);
  return { ok: true, replay: false, state };
}

// choices: array of option indexes (or null) in the quiz's MCQ order.
// codeResults: array of booleans, only from server-side execution; absent means not verified.
export function scoreExam(index, { language, unit, choices, codeResults, bank }) {
  const quiz = index.quizzes[`${language}-${unit}`];
  if (!quiz) return { ok: false, reason: "unknown_exam" };
  if (typeof bank !== "string" || bank !== quiz.h) return { ok: false, reason: "refresh_needed", refresh: true };
  if (!Array.isArray(choices) || choices.length !== quiz.mcq.length || choices.length > MAX_CHOICES) return { ok: false, reason: "bad_choices" };
  let earned = 0, total = 0;
  const missed = new Set();
  quiz.mcq.forEach((item, i) => {
    total += MCQ_POINTS;
    const c = choices[i];
    if (!Number.isInteger(c) || c < 0 || c >= item.n) { missed.add(item.lesson); return; }
    if (c === item.answer) earned += MCQ_POINTS; else missed.add(item.lesson);
  });
  const codeVerified = Array.isArray(codeResults) && codeResults.length === quiz.code.length;
  quiz.code.forEach((item, i) => {
    total += CODE_POINTS;
    if (codeVerified && codeResults[i] === true) earned += CODE_POINTS; else missed.add(item.lesson);
  });
  const percent = total ? Math.round(earned * 100 / total) : 0;
  return { ok: true, earned, total, percent, passed: percent >= PASS_PERCENT, codeVerified, missedLessons: [...missed] };
}

export function recordExam(state, index, input, version) {
  if (typeof version !== "string" || version.length === 0 || version.length > 64) return { ok: false, reason: "bad_version" };
  const scored = scoreExam(index, input);
  if (!scored.ok) return scored;
  const key = `${input.language}-${input.unit}`;
  const prev = state.exams[key];
  // Keep the best verified result; a lower later attempt never removes a pass.
  // `at` is the first time this pass was recorded, so the console can show a date for it.
  const at = (prev && prev.at) || (scored.passed ? Date.now() : 0);
  const keep = prev && prev.percent >= scored.percent ? prev : { percent: scored.percent, passed: scored.passed, codeVerified: scored.codeVerified, version, at };
  state.exams[key] = keep;
  return { ok: true, result: scored, best: keep };
}

// Public identity for a certificate: opt-in only, and never derived from the uid.
export function publicCertificateRecord({ displayName, language, issuedAtMs, randomId }) {
  const name = typeof displayName === "string" ? displayName.trim().slice(0, 60) : "";
  if (!name || !/^[a-f0-9]{32}$/.test(randomId)) return null;
  return { id: randomId, name, track: language, issuedAt: issuedAtMs };
}

// ---- Server grading of per-lesson tests (anti-tamper, not secrecy) ----
// The question bank is public (learning-studio/lesson-tests.json), so the answer key here only stops a forged score.
// key: { lessonId: [correctOptionIndex, ...] }. picks are the ORIGINAL option indexes the learner chose (null = unanswered).
export function gradeLessonTest(index, key, { language, lessonId, picks, bank }) {
  const meta = index.lessons[lessonId];
  if (!meta || meta.language !== language) return { ok: false, reason: "unknown_lesson" };
  const entry = key[lessonId];
  const answers = entry && entry.a;
  if (!Array.isArray(answers) || answers.length === 0) return { ok: false, reason: "no_test" };
  // The client must prove it graded against the same bank (question + options + answer identity). Otherwise refresh first.
  if (typeof bank !== "string" || bank !== entry.h) return { ok: false, reason: "refresh_needed", refresh: true };
  if (!Array.isArray(picks) || picks.length !== answers.length) return { ok: false, reason: "bad_picks" };
  let earned = 0, answered = 0;
  const missed = [];
  answers.forEach((a, i) => {
    const p = picks[i];
    if (p !== null && !(Number.isInteger(p) && p >= 0 && p <= 2)) { missed.push(i); return; }
    if (p !== null) answered += 1;
    if (p === a) earned += 1; else missed.push(i);
  });
  if (picks.some(p => p !== null && !(Number.isInteger(p) && p >= 0 && p <= 2))) return { ok: false, reason: "bad_picks" };
  const total = answers.length;
  // Exact integer rule: 50 percent inclusive, only when every question was answered.
  const passed = answered === total && earned * 100 >= PASS_PERCENT * total;
  return { ok: true, earned, total, percent: Math.round(earned * 100 / total), passed, missed };
}

export function recordLessonTest(state, index, key, input, version) {
  if (typeof version !== "string" || version.length === 0 || version.length > 64) return { ok: false, reason: "bad_version" };
  const g = gradeLessonTest(index, key, input);
  if (!g.ok) return g;
  state.lessonTests = state.lessonTests || {};
  const prev = state.lessonTests[input.lessonId];
  // Best result wins; a later lower attempt never removes a pass.
  const keep = prev && (prev.passed || prev.percent > g.percent) ? prev : { percent: g.percent, passed: g.passed, version };
  state.lessonTests[input.lessonId] = keep;
  // The reward is tied to the first server-verified pass of a lesson. A replay,
  // a better retry or a second device never pays again.
  const firstPass = g.passed === true && !(prev && prev.passed === true);
  if (firstPass) {
    const w = walletOf(state);
    state.wallet = { xp: w.xp + LESSON_REWARD.xp, stars: w.stars + LESSON_REWARD.stars };
  }
  return { ok: true, result: g, best: keep, awarded: firstPass ? { ...LESSON_REWARD } : null };
}

// Unit-exam code tasks are verified only from a server-side execution result (see recordCodeTask).
// Lesson practice tasks inside the chat still run in the learner's browser and are NOT server-verified; eligibility reports that as coverage.
export const normalizeOutput = v => String(v ?? "").replace(/\r\n/g, "\n").split("\n").map(l => l.replace(/\s+$/, "")).join("\n").replace(/\s+$/, "");
export const outputMatches = (stdout, expected) => normalizeOutput(stdout) === normalizeOutput(expected);
export function codeTaskTests(index, { language, unit, item, bank }) {
  const quiz = index.quizzes[`${language}-${unit}`];
  if (!quiz) return { ok: false, reason: "unknown_exam" };
  if (typeof bank !== "string" || bank !== quiz.h) return { ok: false, reason: "refresh_needed", refresh: true };
  const task = Number.isInteger(item) ? quiz.code[item] : undefined;
  if (!task || !Array.isArray(task.tests) || task.tests.length === 0) return { ok: false, reason: "unknown_task" };
  return { ok: true, tests: task.tests };
}
// results: [{ ok: boolean, stdout: string }] produced by the Worker's own execution, one per test. Never from the client.
export function recordCodeTask(state, index, { language, unit, item, bank, results }, version) {
  const t = codeTaskTests(index, { language, unit, item, bank });
  if (!t.ok) return t;
  const passed = Array.isArray(results) && results.length === t.tests.length && t.tests.every((c, i) => results[i] && results[i].ok === true && outputMatches(results[i].stdout, c.expected));
  state.codeTasks = state.codeTasks || {};
  const key = `${language}-${unit}#${item}`;
  const prev = state.codeTasks[key];
  state.codeTasks[key] = prev && prev.passed ? prev : { passed, version };
  return { ok: true, passed, best: state.codeTasks[key] };
}
// Python is the only track with a final comprehensive exam in the current curriculum (python-exam.html).
export const FINAL_EXAM_TRACKS = ["python"];

export const studioNormalize = v => String(v ?? "").replace(/\r\n/g, "\n").replace(/\n$/, "");
// Lesson practice/transfer tasks: expected outputs and cases come from the server-owned index, never from the client.
export function practicePlan(practice, { language, lessonId, phase, bank }) {
  const e = practice[lessonId];
  if (!e || e.language !== language || !["practice", "transfer"].includes(phase) || !e[phase]) return { ok: false, reason: "unknown_task" };
  if (typeof bank !== "string" || bank !== e[phase].h) return { ok: false, reason: "refresh_needed", refresh: true };
  return { ok: true, ref: e[phase].ref, cases: e[phase].cases };
}
// conceptApproved comes from the server-side concept check; results come from the server's own execution.
export function recordPractice(state, practice, { language, lessonId, phase, bank, conceptApproved, results }, version) {
  const p = practicePlan(practice, { language, lessonId, phase, bank });
  if (!p.ok) return p;
  const passed = conceptApproved === true && Array.isArray(results) && results.length === p.cases.length && p.cases.every((c, i) => results[i] && results[i].ok === true && studioNormalize(results[i].stdout) === c.stdout);
  state.practice = state.practice || {};
  const key = `${lessonId}:${phase}`;
  const prev = state.practice[key];
  state.practice[key] = prev && prev.passed ? prev : { passed, version };
  return { ok: true, passed, best: state.practice[key] };
}

// Owner rule (10:33 PM Nov 26, replaces the earlier stricter one): the certificate needs every UNIT EXAM of the track passed (server-scored, 50% inclusive;
// the exam's code part counts inside the exam score), plus the Python final exam for Python. Lesson tests and lesson practice are NOT required.
export function certificateEligibility(state, index, language, practice) {
  const blockers = [];
  const lessonIds = Object.keys(index.lessons).filter(id => index.lessons[id].language === language);
  if (lessonIds.length === 0) return { eligible: false, blockers: ["unknown_track"] };
  const unitKeys = Object.keys(index.quizzes).filter(k => k.startsWith(language + "-"));
  const missingUnits = unitKeys.filter(k => !(state.exams[k] && state.exams[k].passed));
  if (missingUnits.length) blockers.push({ code: "unit_exams", remaining: missingUnits.length, of: unitKeys.length });
  if (FINAL_EXAM_TRACKS.includes(language)) {
    const f = state.finals && state.finals[language];
    if (!(f && f.passed)) blockers.push({ code: "final_exam" });
  }
  return { eligible: blockers.length === 0, blockers };
}

// ---- Certificate records (private recordId, no QR, no public directory) ----
// A record is created only by the server, only when certificateEligibility says every required part is server-verified.
export const CERT_TRACK_NAMES = { python: "Python", javascript: "JavaScript", cpp: "C++", java: "Java" };
export function issueCertificate(state, index, practice, language, nowMs, randomId) {
  state.certs = state.certs || {};
  if (state.certs[language]) return { ok: true, existing: true, cert: state.certs[language] };
  const e = certificateEligibility(state, index, language, practice);
  if (!e.eligible) return { ok: false, reason: "not_eligible", blockers: e.blockers };
  if (typeof randomId !== "string" || !/^[a-f0-9]{32}$/.test(randomId)) return { ok: false, reason: "bad_random" };
  const lessons = Object.keys(index.lessons).filter(id => index.lessons[id].language === language).length;
  const units = Object.keys(index.quizzes).filter(k => k.startsWith(language + "-")).length;
  state.certs[language] = { recordId: randomId, issuedAt: new Date(nowMs).toISOString().replace(/\.\d+Z$/, "Z"), lessonsTotal: lessons, unitExamsTotal: units };
  return { ok: true, existing: false, cert: state.certs[language] };
}
export function listCertificates(state) {
  return Object.entries(state.certs || {}).map(([track, c]) => ({ track, trackName: CERT_TRACK_NAMES[track] || track, issuedAt: c.issuedAt, lessonsCompleted: c.lessonsTotal, lessonsTotal: c.lessonsTotal, unitExamsPassed: c.unitExamsTotal, unitExamsTotal: c.unitExamsTotal, codeTasksVerified: true, recordId: c.recordId }));
}

// ---- Python final exam (15 of a pool; ids are content hashes of the question the learner saw) ----
export function scoreFinalExam(def, { language, answers }) {
  if (language !== "python") return { ok: false, reason: "no_final_exam" };
  if (!Array.isArray(answers) || answers.length !== def.size) return { ok: false, reason: "bad_answers" };
  const seen = new Set();
  let earned = 0;
  for (const a of answers) {
    if (!a || typeof a.id !== "string") return { ok: false, reason: "bad_answers" };
    const q = def.questions[a.id];
    if (!q) return { ok: false, reason: "refresh_needed", refresh: true };
    if (seen.has(a.id)) return { ok: false, reason: "bad_answers" };
    seen.add(a.id);
    if (a.pick !== null && !(Number.isInteger(a.pick) && a.pick >= 0 && a.pick < q.n)) return { ok: false, reason: "bad_answers" };
    if (a.pick === q.a) earned += 1;
  }
  const total = def.size;
  // 50 percent inclusive, exact integers: 15 questions need 8.
  return { ok: true, earned, total, percent: Math.round(earned * 100 / total), passed: earned * 100 >= PASS_PERCENT * total };
}
// The final exam opens only after every unit exam of the track is passed (server-recorded). Returns the missing unit keys.
export function missingUnitExams(state, index, language) {
  const keys = Object.keys(index.quizzes).filter(k => k.startsWith(language + "-"));
  return keys.filter(k => !(state.exams && state.exams[k] && state.exams[k].passed === true));
}
export function recordFinalExam(state, def, input, version) {
  const r = scoreFinalExam(def, input);
  if (!r.ok) return r;
  state.finals = state.finals || {};
  const prev = state.finals[input.language];
  state.finals[input.language] = prev && (prev.passed || prev.percent > r.percent) ? prev : { percent: r.percent, passed: r.passed, version };
  return { ok: true, result: r, best: state.finals[input.language] };
}

// Unit projects: the learner's own code, saved on their account. One record per language+project, capped so a
// single save can never grow the account state without bound. No grading data is stored here.
export const MAX_PROJECT_CODE = 20000;
const projectKey = (language, projectId) => String(language || "") + "::" + String(projectId || "");
function publicProject(rec) {
  return { language: rec.language, projectId: rec.projectId, code: rec.code, passed: rec.passed === true, updatedAt: rec.updatedAt || 0 };
}
export function saveProject(state, { language, projectId, code, passed }, nowMs) {
  const lang = String(language || ""), id = String(projectId || "");
  if (!lang || !id || lang.length > 40 || id.length > 60) return { ok: false, reason: "bad_project" };
  if (typeof code !== "string" || code.length > MAX_PROJECT_CODE) return { ok: false, reason: "bad_code" };
  state.projects = state.projects || {};
  const key = projectKey(lang, id), prev = state.projects[key] || {};
  const isPass = passed === true;
  state.projects[key] = {
    language: lang, projectId: id, code,
    passed: isPass || prev.passed === true,
    passedAt: isPass ? (prev.passedAt || nowMs) : (prev.passedAt || 0),
    updatedAt: nowMs
  };
  return { ok: true, project: publicProject(state.projects[key]) };
}
export function readProject(state, { language, projectId }) {
  const rec = state.projects && state.projects[projectKey(language, projectId)];
  return rec ? publicProject(rec) : null;
}

// Game rewards: one fixed award per game per account, verified on the Worker before any write,
// so a client can never mint stars. Mirrors the old server-side claim exactly (10 XP, 1 star, once).
export const GAME_REWARDS = Object.freeze({ "code-puzzle-hello-world": Object.freeze({ xp: 10, stars: 1 }) });
export const GAME_SOLUTIONS = Object.freeze({ "code-puzzle-hello-world": Object.freeze(["console.log", "(", '"Hello World"', ")", ";"]) });
export function gameSolutionOk(gameId, solution) {
  const want = GAME_SOLUTIONS[gameId];
  if (!want || !Array.isArray(solution) || solution.length !== want.length) return false;
  return solution.every((piece, index) => typeof piece === "string" && piece === want[index]);
}
export function recordGameReward(state, gameId, nowMs) {
  const reward = GAME_REWARDS[gameId];
  if (!reward) return { ok: false, reason: "unknown_game" };
  state.games = state.games || {};
  if (state.games[gameId]) return { ok: true, awarded: false, wallet: walletOf(state) };
  state.games[gameId] = Number(nowMs) || Date.now();
  const w = walletOf(state);
  state.wallet = { xp: w.xp + reward.xp, stars: w.stars + reward.stars };
  return { ok: true, awarded: true, wallet: walletOf(state) };
}

// Legacy per-device game points move into the account wallet once: 10 local points = 1 XP, capped at 200 points (20 XP).
// The flag is stored on the account, so a second device can never add them again, and a new account starts on the wallet.
export const GAME_POINTS_PER_XP = 10, MAX_MIGRATED_POINTS = 200;
export function recordGamePointsMigration(state, points) {
  state.games = state.games || {};
  if (state.games.localMigrated) return { ok: true, migrated: false, xp: 0, wallet: walletOf(state) };
  const n = Number(points);
  if (!Number.isInteger(n) || n < 0) return { ok: false, reason: "bad_points" };
  const xp = Math.floor(Math.min(n, MAX_MIGRATED_POINTS) / GAME_POINTS_PER_XP);
  state.games.localMigrated = Date.now();
  const w = walletOf(state);
  if (xp > 0) state.wallet = { xp: w.xp + xp, stars: w.stars };
  return { ok: true, migrated: xp > 0, xp, wallet: walletOf(state) };
}
