// Extra Academy Directory actions: student profiles, sessions, code share, groups. Runs inside the Durable Object transaction (free plan).
import * as S from "./academy-sessions-core.js";
import * as G from "./academy-groups-core.js";
import * as C from "./competitions-core.js";
import * as M from "./metrics-core.js";
import * as A from "./academy-audit-core.js";
export const EXTRA = new Set(["student", "students", "summary", "guardians", "greview", "agroups", "scr", "sls", "scn", "cput", "cget", "gcr", "gls", "gjoin", "grev", "grem", "gmute", "garch", "gpost", "gread", "gdel", "grep", "myrole", "satt", "sattl", "acr", "als", "amk", "adl", "tls", "gco", "gdelg", "cmpl", "cmpa", "cmps", "cmpr", "cmpsrc", "cmpsrd", "cmpsync", "mping", "mread", "asess", "audit", "purge", "noticetest"]);
const fail = (r) => ({ status: r.status || 400, data: { success: false, message: r.reason } });
const ok = (data = {}) => ({ status: 200, data: { success: true, ...data } });
export async function handleExtra(tx, action, b, now, newId) {
  const uid = String(b.uid || ""), admin = b.admin === true;
  const dir = (await tx.get("dir")) || { apps: {} };
  const app = dir.apps[uid];
  const trainer = !!app && app.status === "approved";
  const stuIdx = (await tx.get("stuidx")) || {};
  const stu = await tx.get("stu:" + uid);
  const activeStudent = !!stu && stu.status === "active";
  const privileged = trainer || admin;
  const canBrowse = privileged || activeStudent;
  const role = admin ? "admin" : trainer ? "trainer" : activeStudent ? "student" : stu ? "student_pending" : app ? "applicant_" + app.status : "none";
  const trainerName = admin && !trainer ? "الإدارة" : (app && app.fullName) || "";
  // Owner console audit trail: one capped array in this object, written with the decision it records.
  const audit = async (what, fields = {}) => { const log = (await tx.get("audit")) || []; const r = A.recordAudit(log, { action: what, actorUid: uid, ...fields }, now, newId()); if (r.ok) await tx.put("audit", r.log); };
  // Competitions board: any signed-in account reads approved entries; only the exact admin writes. Entries start as drafts.
  // Aggregate counters: any signed-in account may send one ping; only the exact admin may read.
  if (action === "mping") { const m = (await tx.get("metrics")) || M.emptyMetrics(); const r = await M.recordPing(m, uid, b.value || {}, now); if (!r.ok) return fail({ status: 400, reason: r.reason }); await tx.put("metrics", m); if (b.value && b.value.kind === "visit") { const people = (await tx.get("people")) || {}; if (await M.recordPerson(people, uid, b.value.name, now)) await tx.put("people", people); } return ok(); }
  if (action === "mread") { if (!admin) return fail({ status: 403, reason: "forbidden" }); const m = (await tx.get("metrics")) || M.emptyMetrics(); return ok({ ...M.readMetrics(m, now, 30), people: M.readPeople((await tx.get("people")) || {}, m) }); }
  // Internal only (scheduled job); not in the public route table.
  if (action === "cmpsync") { const cmp = (await tx.get("cmp")) || {}; const r = C.syncDrafts(cmp, Array.isArray(b.items) ? b.items.slice(0, 50) : [], now); if (r.added || r.updated) await tx.put("cmp", cmp); return ok(r); }
  if (action === "cmpl") { const cmp = (await tx.get("cmp")) || {}; return ok({ items: C.listPublic(cmp, new Date(now).toISOString().slice(0, 10)) }); }
  if (["cmpa", "cmps", "cmpr", "cmpsrc", "cmpsrd"].includes(action)) {
    if (!admin) return fail({ status: 403, reason: "forbidden" });
    const cmp = (await tx.get("cmp")) || {}, src = (await tx.get("cmpsrc")) || {}; let r;
    if (action === "cmpa") return ok({ items: C.listAdmin(cmp, new Date(now).toISOString().slice(0, 10)), sources: Object.values(src) });
    if (action === "cmps") { const v = C.validateContest(b.value); if (!v.ok) return fail({ status: 400, reason: v.reason }); r = C.saveContest(cmp, newId(), { ...v.value, id: String((b.value && b.value.id) || "") }, "manual", now); if (!r.ok) return fail(r); await tx.put("cmp", cmp); await audit("contest_saved", { targetId: r.contest.id }); return ok({ id: r.contest.id }); }
    if (action === "cmpr") { r = C.reviewContest(cmp, String(b.id || ""), String(b.decision || ""), now); if (!r.ok) return fail(r); await tx.put("cmp", cmp); await audit("contest_review_" + String(b.decision || ""), { targetId: String(b.id || "") }); return ok(); }
    if (action === "cmpsrc") { const v = C.validateSource(b.value); if (!v.ok) return fail({ status: 400, reason: v.reason }); r = C.saveSource(src, newId(), { ...v.value, id: String((b.value && b.value.id) || "") }, now); if (!r.ok) return fail(r); await tx.put("cmpsrc", src); return ok({ id: r.source.id }); }
    r = C.deleteSource(src, String(b.id || "")); if (!r.ok) return fail(r); await tx.put("cmpsrc", src); await audit("contest_source_deleted", { targetId: String(b.id || "") }); return ok();
  }
  if (action === "myrole") { const sp = stu ? { ageBand: stu.ageBand, grade: stu.grade, skillLevel: stu.skillLevel, interests: stu.interests, learningGoals: stu.learningGoals, learningNeeds: stu.learningNeeds, preferredSchedule: stu.preferredSchedule, status: stu.status } : null;
    return ok({ role, application: app ? app.status : null, student: stu ? stu.status : null, studentProfile: sp }); }
  if (action === "student") {
    const v = S.validateStudent(b.value); if (!v.ok) return fail({ status: 400, reason: v.reason });
    const r = S.saveStudent(stuIdx, stu, uid, b.email, v.value, now); if (!r.ok) return fail(r);
    await tx.put("stu:" + uid, r.rec); await tx.put("stuidx", stuIdx);
    return ok({ status: r.rec.status });
  }
  // Owner-only permanent delete: removes the stored student profile and/or trainer application for one uid,
  // plus its directory index entry, and records the deletion in the audit trail. Nothing is archived.
  if (admin && action === "purge") {
    const target = String(b.target || "").slice(0, 128);
    if (!target) return fail({ status: 400, reason: "bad_target" });
    const removed = [];
    if (dir.apps && dir.apps[target]) { delete dir.apps[target]; await tx.put("dir", dir); removed.push("application"); }
    if (stuIdx[target]) { delete stuIdx[target]; await tx.put("stuidx", stuIdx); removed.push("student_index"); }
    if (await tx.get("stu:" + target)) { await tx.delete("stu:" + target); removed.push("student"); }
    if (!removed.length) return ok({ removed: [] });
    await audit("record_purged", { targetId: target, what: removed.join(",") });
    return ok({ removed });
  }
  if (admin && action === "summary") {
    const apps = Object.values(dir.apps); const ses = (await tx.get("ses")) || {}; const grp = (await tx.get("grp")) || {}; const rep = (await tx.get("rep")) || [];
    return ok({ trainersPending: apps.filter(a => a.status === "pending").length, trainersApproved: apps.filter(a => a.status === "approved").length, students: Object.keys(stuIdx).length,
      guardiansPending: S.listPendingGuardians(stuIdx, 1000).length, sessionsUpcoming: S.listSessions(ses, "", now).length, groups: Object.values(grp).filter(g => !g.archived).length, reports: rep.length });
  }
  if (admin && action === "guardians") return ok({ items: S.listPendingGuardians(stuIdx, 50) });
  // Owner-only learner directory: every student profile the directory holds, newest first, with the fields the
  // admin console shows. Read from the directory index, so it stays one bounded pass.
  if (admin && action === "students") {
    const ids = Object.keys(stuIdx);
    const items = [];
    for (const id of ids.slice(0, 200)) {
      const rec = (await tx.get("stu:" + id)) || {};
      const at = stuIdx[id] && stuIdx[id].t;
      items.push({ uid: id, displayName: rec.displayName || "", email: rec.email || (stuIdx[id] && stuIdx[id].e) || "", ageBand: rec.ageBand || (stuIdx[id] && stuIdx[id].a) || "", grade: rec.grade || "",
        skillLevel: rec.skillLevel || "", interests: rec.interests || [], learningGoals: rec.learningGoals || "", learningNeeds: rec.learningNeeds || "",
        preferredSchedule: rec.preferredSchedule || "", status: rec.status || (stuIdx[id] && stuIdx[id].s) || "", guardianVerified: rec.guardianVerified === true,
        createdAt: rec.createdAt || at || null, updatedAt: rec.updatedAt || at || null });
    }
    items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return ok({ items: items.slice(0, 100), total: ids.length });
  }
  if (admin && action === "greview") {
    const target = String(b.target || ""); const rec = await tx.get("stu:" + target);
    const r = S.reviewGuardian(stuIdx, rec, String(b.decision || ""), now); if (!r.ok) return fail(r);
    await tx.put("stu:" + target, r.rec); await tx.put("stuidx", stuIdx); await audit("student_guardian_consent_" + (r.rec.guardianVerified ? "verified" : "held"), { targetUid: target, reason: String(b.decision || "") }); return ok({ status: r.rec.status });
  }
  if (admin && action === "agroups") {
    const grp = (await tx.get("grp")) || {}; const rep = (await tx.get("rep")) || [];
    return ok({ groups: G.listGroups(grp, uid, true), reports: rep.slice(-50).reverse() });
  }
  // Owner console: the decisions recorded so far.
  if (action === "audit") { if (!admin) return fail({ status: 403, reason: "forbidden" }); return ok({ items: A.listAudit((await tx.get("audit")) || []) }); }
  // Owner console: every class in the store, not only the caller's.
  if (action === "asess") { if (!admin) return fail({ status: 403, reason: "forbidden" }); return ok({ sessions: S.listAdminSessions((await tx.get("ses")) || {}, now) }); }
  if (["agroups", "summary", "guardians", "greview", "students"].includes(action)) return fail({ status: 403, reason: "forbidden" });
  if (action === "tls") { if (!canBrowse) return fail({ status: 403, reason: "profile_required" }); return ok({ trainers: G.listTrainers(dir.apps, (await tx.get("grp")) || {}) }); }
  // Sessions
  const ses = (await tx.get("ses")) || {}; const codes = (await tx.get("code")) || {};
  const grp = (await tx.get("grp")) || {};
  const inGroup = s => !s.groupId || admin || (grp[s.groupId] && G.roleOf(grp[s.groupId], uid) !== "none" && G.roleOf(grp[s.groupId], uid) !== "pending");
  if (action === "scr") {
    if (!privileged) return fail({ status: 403, reason: "trainer_only" });
    const v = S.validateSession(b.value, now); if (!v.ok) return fail({ status: 400, reason: v.reason });
    const gid = String((b.value && b.value.groupId) || "");
    if (gid && (!grp[gid] || (grp[gid].owner !== uid && !admin))) return fail({ status: 403, reason: "not_your_group" });
    const r = S.createSession(ses, newId(), uid, trainerName, { ...v.value, ...(gid ? { groupId: gid } : {}) }, now); if (!r.ok) return fail(r);
    await tx.put("ses", ses); return ok({ id: r.session.id });
  }
  if (action === "sls") { if (!canBrowse) return fail({ status: 403, reason: "profile_required" }); return ok({ sessions: S.listSessions(ses, uid, now, inGroup), role }); }
  if (action === "satt") { // join tap: records that this account opened the session link (idempotent, no names stored)
    const s = ses[String(b.id || "")]; if (!s || s.canceled) return fail({ status: 404, reason: "not_found" });
    if (!canBrowse || !inGroup(s)) return fail({ status: 403, reason: "profile_required" });
    s.att = s.att || {}; if (!s.att[uid] && Object.keys(s.att).length < 300) s.att[uid] = now;
    await tx.put("ses", ses); return ok();
  }
  if (action === "sattl") { // owner or admin: who tapped join. Group sessions show group nicknames only; others show a count.
    const s = ses[String(b.id || "")]; if (!s) return fail({ status: 404, reason: "not_found" });
    if (s.owner !== uid && !admin) return fail({ status: 403, reason: "forbidden" });
    const att = s.att || {}, g = s.groupId && grp[s.groupId];
    const names = g ? Object.keys(att).map(u => (g.members[u] && g.members[u].nick) || "").filter(Boolean) : [];
    return ok({ count: Object.keys(att).length, names: names.slice(0, 100) });
  }
  if (["acr", "als", "amk", "adl"].includes(action)) {
    if (!canBrowse) return fail({ status: 403, reason: "profile_required" });
    const asg = (await tx.get("asg")) || {}; const gid = String(b.gid || ""), g = grp[gid]; let r;
    if (action === "acr") r = G.createAssignment(asg, g, uid, admin, b.value, newId(), now);
    else if (action === "als") r = G.listAssignments(asg, g, uid, admin);
    else if (action === "amk") r = G.markAssignment(asg, g, uid, String(b.id || ""), b.on !== false, now);
    else r = G.deleteAssignment(asg, g, uid, admin, String(b.id || ""));
    if (!r.ok) return fail(r);
    if (action !== "als") await tx.put("asg", asg);
    return ok(r);
  }
  if (action === "scn") { const r = S.cancelSession(ses, String(b.id || ""), uid, admin); if (!r.ok) return fail(r); await tx.put("ses", ses); if (admin) await audit("live_class_cancelled_by_admin", { targetId: String(b.id || "") }); return ok(); }
  if (action === "cput") {
    const r = S.putCode(ses, codes, String(b.id || ""), uid, b.code, b.lang, now); if (!r.ok) return fail(r);
    for (const k of Object.keys(codes)) if (!ses[k] || ses[k].canceled) delete codes[k];
    await tx.put("code", codes); return ok({ v: r.v });
  }
  if (action === "cget") {
    const s = ses[String(b.id || "")]; if (!canBrowse || (s && !inGroup(s))) return fail({ status: 403, reason: "profile_required" });
    const r = S.getCode(ses, codes, String(b.id || ""), b.since); if (!r.ok) return fail(r); return ok(r);
  }
  // Groups
  const gid = String(b.gid || ""); const group = grp[gid];
  if (action === "gcr") {
    if (!privileged) return fail({ status: 403, reason: "trainer_only" });
    const v = G.validateGroup(b.value); if (!v.ok) return fail({ status: 400, reason: v.reason });
    const r = G.createGroup(grp, newId(), uid, admin && !trainer ? "الإدارة" : trainerName, v.value, now, admin && !trainer); if (!r.ok) return fail(r);
    await tx.put("grp", grp); return ok({ id: r.group.id });
  }
  if (action === "gls") { if (!canBrowse) return fail({ status: 403, reason: "profile_required" }); return ok({ groups: G.listGroups(grp, uid, false), role }); }
  if (action === "gjoin") {
    if (!activeStudent) return fail({ status: 403, reason: stu ? "guardian_pending" : "profile_required" });
    const r = G.requestJoin(group, uid, b.nick, now); if (!r.ok) return fail(r); await tx.put("grp", grp); return ok();
  }
  let r;
  if (action === "grev") r = G.reviewJoin(group, uid, admin, String(b.target || ""), String(b.decision || ""), now);
  else if (action === "grem") r = G.removeMember(group, uid, admin, String(b.target || uid));
  else if (action === "gmute") r = G.setMute(group, uid, admin, String(b.target || ""), b.on === true);
  else if (action === "garch") r = G.archiveGroup(group, uid, admin);
  else if (action === "gco") r = G.setCoAdmin(group, uid, admin, String(b.target || ""), b.on === true);
  else if (action === "gdelg") {
    if (!admin) return fail({ status: 403, reason: "forbidden" });
    if (!group) return fail({ status: 404, reason: "not_found" });
    delete grp[gid]; const asg = (await tx.get("asg")) || {}; for (const k of Object.keys(asg)) if (asg[k] && asg[k].gid === gid) delete asg[k];
    await tx.put("grp", grp); await tx.put("asg", asg); await tx.put("msg:" + gid, []); await audit("teacher_group_deleted", { targetId: gid }); return ok();
  }
  if (r) { if (!r.ok) return fail(r); await tx.put("grp", grp); if (admin && action === "garch") await audit(group && group.archived ? "teacher_group_suspended" : "teacher_group_restored", { targetId: gid }); return ok(); }
  const msgs = (await tx.get("msg:" + gid)) || [];
  if (action === "gpost") { r = G.postMessage(group, msgs, uid, admin, b.text, b.kind, newId(), now); if (!r.ok) return fail(r); group.lastAt = now; await tx.put("grp", grp); await tx.put("msg:" + gid, msgs); return ok(); }
  if (action === "gread") { r = G.readMessages(group, msgs, uid, admin, b.since); if (!r.ok) return fail(r); return ok(r); }
  if (action === "gdel") { r = G.deleteMessage(group, msgs, uid, admin, String(b.mid || "")); if (!r.ok) return fail(r); await tx.put("msg:" + gid, msgs); if (admin) await audit("group_message_deleted", { targetId: gid }); return ok(); }
  if (action === "grep") { const rep = (await tx.get("rep")) || []; r = G.reportMessage(group, msgs, rep, uid, String(b.mid || ""), now); if (!r.ok) return fail(r); await tx.put("rep", rep); return ok(); }
  return { status: 404, data: { success: false } };
}
