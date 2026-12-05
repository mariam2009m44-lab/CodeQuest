// Student profiles, sessions, code share and trainer groups. Mock Firebase tokens (not real Firebase claims).
import { test } from "node:test";
import assert from "node:assert/strict";
import { boot } from "./helpers-boot.mjs";
import * as SESS_CORE from "../academy-sessions-core.js";
import * as AUDIT from "../academy-audit-core.js";
const app = { fullName: "سارة أحمد", specialties: ["python"], bio: "مدرسة برمجة للأطفال لديها خبرة سنتين في التدريس.", availability: "مساءً" };
const adult = { ageBand: "18+", skillLevel: "beginner", interests: ["python"] };
const kid = { ageBand: "13-15", skillLevel: "beginner", interests: ["python"], guardianConsent: true };
const P = "/api/academy/";
async function world() {
  const w = boot({}); w.env.ACADEMY_APPLICATIONS = "on"; w.env.ACADEMY_ADMIN_UIDS = "uidE";
  const c = (p, token, body = {}) => w.call(P + p, { token, body });
  await c("instructor-application", "tokV", app); await c("admin/review", "tokE", { uid: "uidV", decision: "approved" });
  await c("student-profile", "tokA", adult); await c("student-profile", "tokB", kid);
  return { w, c };
}
const future = () => Date.now() + 3600e3;
const sess = { title: "أساسيات Python", track: "python", startsAt: future(), durationMin: 60, linkUrl: "https://meet.google.com/abc-defg-hij" };
test("off by default: new routes are 503 after auth and 401 anonymous", async () => {
  const w = boot({});
  for (const p of ["student-profile", "sessions/list", "groups/list", "admin/summary", "admin/students"]) { assert.equal((await w.call(P + p, { token: "tokA", body: {} })).status, 503, p); assert.equal((await w.call(P + p, { body: {} })).status, 401, p); }
});
test("learner directory: owner only, newest first, with the fields the console shows", async () => {
  const { c } = await world();
  assert.equal((await c("admin/students", "tokA")).status, 403, "a learner cannot list the directory");
  assert.equal((await c("admin/students", "tokB")).status, 403, "a pending learner cannot either");
  const d = await c("admin/students", "tokE");
  assert.equal(d.status, 200);
  assert.ok(Array.isArray(d.data.items), "items is a list");
  assert.equal(typeof d.data.total, "number");
  assert.ok(d.data.total >= d.data.items.length);
  for (const it of d.data.items) {
    assert.equal(typeof it.uid, "string");
    assert.ok("email" in it && "ageBand" in it && "status" in it, "the console fields are present");
    assert.ok("createdAt" in it && "updatedAt" in it, "registration and last update are present");
    assert.ok(!("guardianConsentToken" in it), "no internal token is exposed");
  }
  const stamps = d.data.items.map(x => x.createdAt || 0);
  assert.deepEqual(stamps, [...stamps].sort((a, b) => b - a), "newest first");
});
test("learner progress: owner only, counts and best exam percent, never code", async () => {
  const { c } = await world();
  assert.equal((await c("admin/student-progress", "tokA", { uid: "uidA" })).status, 403, "a learner cannot read another learner's progress");
  assert.equal((await c("admin/student-progress", "tokB", { uid: "uidA" })).status, 403);
  assert.equal((await c("admin/student-progress", "tokE", {})).status, 400, "a target is required");
  const r = await c("admin/student-progress", "tokE", { uid: "uidA" });
  assert.equal(r.status, 200);
  const p = r.data.progress;
  for (const k of ["lessonsDone", "lessonTestsPassed", "examsPassed"]) assert.equal(typeof p[k], "number", k);
  assert.ok("bestExamPercent" in p);
  assert.ok(!("lessons" in r.data) && !("resume" in r.data), "no raw progress record is returned");
});
test("the account name is optional, bounded, and shown to the owner when present", async () => {
  const { c } = await world();
  await c("student-profile", "tokA", { ...adult, displayName: "  نور حسن  " });
  const withName = (await c("admin/students", "tokE")).data.items.find(x => x.uid === "uidA");
  assert.equal(withName.displayName, "نور حسن", "trimmed, and stored with the profile");
  const noName = (await c("admin/students", "tokE")).data.items.find(x => x.uid === "uidB");
  assert.equal(noName.displayName, "", "a profile without an account name is still valid");
  await c("student-profile", "tokA", { ...adult, displayName: "ن".repeat(200) });
  const long = (await c("admin/students", "tokE")).data.items.find(x => x.uid === "uidA");
  assert.equal(long.displayName.length, 80, "a long name is cut to 80 characters, never rejected");
});
test("student profile: adult active, under-18 pending until the owner confirms the guardian", async () => {
  const { c } = await world();
  assert.equal((await c("my-role", "tokA")).data.role, "student");
  assert.equal((await c("my-role", "tokB")).data.role, "student_pending");
  assert.equal((await c("student-profile", "tokU", { ...kid, guardianConsent: false })).status, 400);
  assert.equal((await c("sessions/list", "tokB")).status, 403, "pending under-18 cannot see sessions");
  assert.equal((await c("admin/guardians", "tokB")).status, 403);
  const g = await c("admin/guardians", "tokE"); assert.equal(g.data.items.length, 1);
  assert.equal((await c("admin/guardian-review", "tokE", { target: "uidB", decision: "verified" })).data.status, "active");
  assert.equal((await c("sessions/list", "tokB")).status, 200);
});
test("sessions: only approved trainers or the owner create; link host is allow-listed; students read; code share is trainer-write, student-read", async () => {
  const { c } = await world();
  assert.equal((await c("sessions/create", "tokA", sess)).status, 403);
  assert.equal((await c("sessions/create", "tokV", { ...sess, linkUrl: "https://evil.example/x" })).data.message, "link_not_allowed");
  assert.equal((await c("sessions/create", "tokV", { ...sess, linkUrl: "http://meet.google.com/x" })).status, 400);
  assert.equal((await c("sessions/create", "tokV", { ...sess, linkUrl: "https://meet.google.com.evil.com/x" })).status, 400);
  const mk = await c("sessions/create", "tokV", sess); assert.equal(mk.status, 200);
  const l = await c("sessions/list", "tokA"); assert.equal(l.data.sessions.length, 1); assert.equal(l.data.sessions[0].mine, false);
  const id = mk.data.id;
  assert.equal((await c("sessions/code-put", "tokA", { id, code: "x" })).status, 403);
  assert.equal((await c("sessions/code-put", "tokV", { id, code: "print(1)", lang: "python" })).status, 200);
  const g = await c("sessions/code-get", "tokA", { id, since: 0 }); assert.equal(g.data.code, "print(1)");
  assert.equal((await c("sessions/code-get", "tokA", { id, since: g.data.v })).data.changed, false);
  assert.equal((await c("sessions/code-put", "tokV", { id, code: "y".repeat(7000) })).status, 400);
  assert.equal((await c("sessions/cancel", "tokA", { id })).status, 403);
  assert.equal((await c("sessions/cancel", "tokV", { id })).status, 200);
  assert.equal((await c("sessions/list", "tokA")).data.sessions.length, 0);
});
test("groups: trainer creates, student asks, trainer approves, text only, no links from students, mute, report, remove, admin sees all", async () => {
  const { w, c } = await world();
  assert.equal((await c("groups/create", "tokA", { name: "مجموعة", track: "python" })).status, 403);
  const gid = (await c("groups/create", "tokV", { name: "مجموعة بايثون", description: "للمبتدئين", track: "python" })).data.id;
  assert.equal((await c("groups/join", "tokB", { gid, nick: "نور" })).status, 403, "pending guardian cannot join");
  assert.equal((await c("groups/join", "tokA", { gid, nick: "" })).data.message, "nickname_required");
  assert.equal((await c("groups/join", "tokA", { gid, nick: "علي" })).status, 200);
  assert.equal((await c("groups/post", "tokA", { gid, text: "مرحبا" })).status, 403, "not a member yet");
  assert.equal((await c("groups/review", "tokA", { gid, target: "uidA", decision: "approve" })).status, 403);
  assert.equal((await c("groups/review", "tokV", { gid, target: "uidA", decision: "approve" })).status, 200);
  assert.equal((await c("groups/post", "tokA", { gid, text: "ادخلوا https://x.com" })).data.message, "no_links_or_contacts");
  assert.equal((await c("groups/post", "tokA", { gid, text: "واتساب 01012345678" })).data.message, "no_links_or_contacts");
  assert.equal((await c("groups/post", "tokA", { gid, text: "سؤال عن الدرس" })).status, 200);
  assert.equal((await c("groups/post", "tokA", { gid, text: "سؤال ثاني" })).status, 429);
  assert.equal((await c("groups/post", "tokA", { gid, text: "إعلان", kind: "ann" })).data.message, "announce_owner_only");
  assert.equal((await c("groups/post", "tokV", { gid, text: "الجلسة غدًا https://meet.google.com/a", kind: "ann" })).status, 200);
  const r = await c("groups/read", "tokA", { gid, since: 0 }); assert.equal(r.data.items.length, 2); assert.equal(r.data.items[1].kind, "ann"); assert.equal(r.data.members[0].uid, undefined, "students never see member ids");
  assert.equal((await c("groups/read", "tokB", { gid })).status, 403, "non-member cannot read");
  const mid = r.data.items[1].id;
  assert.equal((await c("groups/report", "tokA", { gid, mid })).status, 200);
  assert.equal((await c("admin/groups", "tokE")).data.reports.length, 1);
  assert.equal((await c("admin/groups", "tokA")).status, 403);
  assert.equal((await c("groups/mute", "tokV", { gid, target: "uidA", on: true })).status, 200);
  assert.equal((await c("groups/post", "tokA", { gid, text: "هل أنا مكتوم" })).data.message, "muted");
  assert.equal((await c("groups/delete-msg", "tokA", { gid, mid })).status, 403);
  assert.equal((await c("groups/delete-msg", "tokV", { gid, mid })).status, 200);
  assert.equal((await c("groups/read", "tokA", { gid, since: 0 })).data.items.length, 1);
  assert.equal((await c("groups/remove", "tokV", { gid, target: "uidA" })).status, 200);
  assert.equal((await c("groups/read", "tokA", { gid })).status, 403);
  assert.equal((await c("groups/read", "tokE", { gid })).status, 200, "owner (admin) can read any group");
  assert.equal((await c("admin/summary", "tokE")).data.groups, 1);
});
test("a session tied to a group is hidden from non-members", async () => {
  const { c } = await world();
  const gid = (await c("groups/create", "tokV", { name: "مجموعة خاصة", track: "python" })).data.id;
  await c("groups/join", "tokA", { gid, nick: "علي" }); await c("groups/review", "tokV", { gid, target: "uidA", decision: "approve" });
  assert.equal((await c("sessions/create", "tokV", { ...sess, groupId: "nope" })).status, 403);
  assert.equal((await c("sessions/create", "tokV", { ...sess, groupId: gid })).status, 200);
  assert.equal((await c("sessions/list", "tokA")).data.sessions.length, 1);
  await c("admin/guardian-review", "tokE", { target: "uidB", decision: "verified" });
  assert.equal((await c("sessions/list", "tokB")).data.sessions.length, 0);
});
test("attendance: an active student's join tap is recorded once; only the owner or admin reads it; pending students and strangers cannot", async () => {
  const { c } = await world();
  const mk = await c("sessions/create", "tokV", sess); assert.equal(mk.data.success, true); const id = mk.data.id;
  assert.equal((await c("sessions/attend", "tokA", { id })).status, 200); assert.equal((await c("sessions/attend", "tokA", { id })).status, 200);
  assert.equal((await c("sessions/attend", "tokB", { id })).status, 403);
  assert.equal((await c("sessions/attendance", "tokA", { id })).status, 403);
  const r = await c("sessions/attendance", "tokV", { id }); assert.equal(r.data.count, 1); assert.deepEqual(r.data.names, []);
  const mine = (await c("sessions/list", "tokV")).data.sessions.find(x => x.id === id); assert.equal(mine.attended, 1);
  const theirs = (await c("sessions/list", "tokA")).data.sessions.find(x => x.id === id); assert.equal("attended" in theirs, false);
});

import { MEMBER_CAP, reviewJoin } from "../academy-groups-core.js";
test("group size cap is 256 for every group (owner decision): the 257th approval is refused", () => {
  assert.equal(MEMBER_CAP, 256);
  const g = { owner: "o", members: {}, pending: {}, muted: {} };
  for (let i = 0; i < 257; i++) g.pending["u" + i] = { nick: "n" + i, at: 1 };
  for (let i = 0; i < 256; i++) assert.equal(reviewJoin(g, "o", false, "u" + i, "approve", 2).ok, true);
  const r = reviewJoin(g, "o", false, "u256", "approve", 3); assert.equal(r.ok, false); assert.equal(r.reason, "group_full");
});

test("demo day: session kind is kept, unknown kinds fall back to lesson", async () => {
  const { c } = await world();
  const a = await c("sessions/create", "tokV", { ...sess, kind: "demo" }); const b = await c("sessions/create", "tokV", { ...sess, kind: "x" });
  const l = (await c("sessions/list", "tokV")).data.sessions;
  assert.equal(l.find(x => x.id === a.data.id).kind, "demo"); assert.equal(l.find(x => x.id === b.data.id).kind, "lesson");
});

import { createAssignment, listAssignments, markAssignment, deleteAssignment } from "../academy-groups-core.js";
test("assignments: owner posts, members tick done, owner sees names, outsiders refused", () => {
  const g = { id: "g1", owner: "o", members: { a: { nick: "نور" }, b: { nick: "سلمى" } }, pending: { p: { nick: "x" } }, muted: {} }, asg = {};
  assert.equal(createAssignment(asg, g, "a", false, { title: "تمرين 1" }, "i1", 1000).status, 403);
  assert.equal(createAssignment(asg, g, "o", false, { title: "x" }, "i1", 1000).reason, "invalid");
  assert.equal(createAssignment(asg, g, "o", false, { title: "تمرين الحلقات", text: "حل 3 مسائل", due: 5000 }, "i1", 1000).ok, true);
  assert.equal(markAssignment(asg, g, "p", "i1", true, 2000).status, 403);
  assert.equal(markAssignment(asg, g, "a", "i1", true, 2000).ok, true); markAssignment(asg, g, "a", "i1", true, 3000);
  const m = listAssignments(asg, g, "a", false); assert.equal(m.items[0].done, true); assert.equal("doneCount" in m.items[0], false);
  const o = listAssignments(asg, g, "o", false); assert.equal(o.items[0].doneCount, 1); assert.deepEqual(o.items[0].doneNames, ["نور"]);
  assert.equal(listAssignments(asg, g, "z", false).status, 403);
  assert.equal(markAssignment(asg, g, "a", "i1", false, 4000).ok, true); assert.equal(listAssignments(asg, g, "o", false).items[0].doneCount, 0);
  assert.equal(deleteAssignment(asg, g, "a", false, "i1").status, 403); assert.equal(deleteAssignment(asg, g, "o", false, "i1").ok, true); assert.equal(listAssignments(asg, g, "o", false).items.length, 0);
});
test("assignments routes work end to end through the Worker", async () => {
  const { c } = await world();
  const gid = (await c("groups/create", "tokV", { name: "مجموعة بايثون", description: "", track: "python" })).data.id;
  await c("groups/join", "tokA", { gid, nick: "علي" }); await c("groups/review", "tokV", { gid, target: "uidA", decision: "approve" });
  assert.equal((await c("assignments/create", "tokA", { gid, title: "تمرين 1" })).status, 403);
  const mk = await c("assignments/create", "tokV", { gid, title: "تمرين الحلقات", text: "حل مسألتين" }); assert.equal(mk.status, 200);
  assert.equal((await c("assignments/mark", "tokA", { gid, id: mk.data.id, on: true })).status, 200);
  assert.equal((await c("assignments/list", "tokV", { gid })).data.items[0].doneCount, 1);
  assert.equal((await c("assignments/list", "tokA", { gid })).data.items[0].done, true);
});

import { removeMember, requestJoin } from "../academy-groups-core.js";
test("a student can withdraw a pending request and leave a group; nobody else can remove them", () => {
  const g = { id: "g", owner: "o", members: { m: { nick: "نور" } }, pending: {}, muted: {} };
  assert.equal(requestJoin(g, "p", "سلمى", 1).ok, true); assert.equal(removeMember(g, "x", false, "p").ok, false);
  assert.equal(removeMember(g, "p", false, "p").ok, true); assert.equal(Object.keys(g.pending).length, 0);
  assert.equal(removeMember(g, "m", false, "m").ok, true); assert.equal(Object.keys(g.members).length, 0);
});

import { listGroups } from "../academy-groups-core.js";
test("rejected request is shown to the student once and can be re-sent; lastAt only for members", () => {
  const g = { id: "g", name: "n", owner: "o", members: { m: { nick: "a" } }, pending: {}, muted: {}, lastAt: 77, createdAt: 1 };
  requestJoin(g, "p", "سلمى", 1); assert.equal(reviewJoin(g, "o", false, "p", "reject", 2).ok, true);
  assert.equal(listGroups({ g }, "p", false)[0].rejected, true); assert.equal("lastAt" in listGroups({ g }, "p", false)[0], false);
  assert.equal(listGroups({ g }, "m", false)[0].lastAt, 77); assert.equal("rejected" in listGroups({ g }, "m", false)[0], false);
  assert.equal(requestJoin(g, "p", "سلمى", 3).ok, true); assert.equal("rejected" in listGroups({ g }, "p", false)[0], false);
});

import { listTrainers } from "../academy-groups-core.js";
test("trainer directory lists approved trainers only and exposes no private fields", async () => {
  const apps = { u1: { status: "approved", fullName: "مدرب تجريبي", specialties: ["python"], teachingLevels: ["beginner"], ageGroups: ["10-12"], bio: "ب".repeat(300), email: "x@y.test", portfolioUrl: "https://a.test", linkedinUrl: "https://b.test" }, u2: { status: "pending", fullName: "طلب" } };
  const l = listTrainers(apps, { g: { owner: "u1", archived: false }, h: { owner: "u1", archived: true } });
  assert.equal(l.length, 1); assert.equal(l[0].groups, 1); assert.equal(l[0].bio.length, 240);
  assert.deepEqual(Object.keys(l[0]).sort(), ["ageGroups", "bio", "groups", "levels", "name", "specialties"]);
  const { c } = await world(); const r = await c("trainers/list", "tokA"); assert.equal(r.status, 200); assert.ok(Array.isArray(r.data.trainers));
  assert.equal((await c("trainers/list", "tokB")).status, 403); assert.equal((await c("trainers/list", "")).status, 401);
});

import * as GC from "../academy-groups-core.js";
test("admin groups: larger cap, supervisor can moderate, no 8 cap anywhere, supervisor can moderate", () => {
  const g = {}; const a = GC.createGroup(g, "A", "adm", "الإدارة", { name: "مجموعة كبيرة", description: "", track: "python" }, 1, true).group;
  const t = GC.createGroup(g, "T", "trn", "مدرب", { name: "مجموعة صغيرة", description: "", track: "python" }, 1, false).group;
  assert.equal(GC.capOf(a), 256); assert.equal(GC.capOf(t), 256);
  for (let i = 0; i < 20; i++) { a.pending["s" + i] = { nick: "طالب" + i, at: 1 }; assert.equal(GC.reviewJoin(a, "adm", true, "s" + i, "approve", 2).ok, true); }
  assert.equal(Object.keys(a.members).length, 20);
  for (let i = 0; i < 12; i++) { t.pending["s" + i] = { nick: "طالب" + i, at: 1 }; assert.equal(GC.reviewJoin(t, "trn", false, "s" + i, "approve", 2).ok, true); }
  for (let i = 0; i < 256; i++) a.members["f" + i] = { nick: "ن" + i, at: 1 }; a.pending.y = { nick: "زائد", at: 1 }; assert.equal(GC.reviewJoin(a, "adm", true, "y", "approve", 3).reason, "group_full"); for (let i = 0; i < 256; i++) delete a.members["f" + i]; delete a.pending.y;
  assert.equal(GC.reviewJoin(t, "stranger", false, "x", "approve", 3).reason, "forbidden");
  assert.equal(GC.setCoAdmin(a, "s2", false, "s1", true).reason, "forbidden");
  assert.equal(GC.setCoAdmin(a, "adm", true, "nobody", true).reason, "not_member");
  assert.equal(GC.setCoAdmin(a, "adm", true, "s1", true).ok, true);
  a.pending.p = { nick: "جديد", at: 1 };
  assert.equal(GC.reviewJoin(a, "s1", false, "p", "approve", 4).ok, true);   // supervisor approves
  assert.equal(GC.setMute(a, "s1", false, "s5", true).ok, true);
  assert.equal(GC.setMute(a, "s3", false, "s5", false).reason, "forbidden"); // plain member cannot
  const msgs = []; assert.equal(GC.postMessage(a, msgs, "s1", false, "إعلان", "ann", "m1", 10).ok, true); assert.equal(msgs[0].role, "supervisor");
  const r = GC.readMessages(a, msgs, "s1", false, 0); assert.equal(r.role, "co"); assert.equal(r.members.filter(m => m.co).length, 1); assert.ok(r.members.every(m => typeof m.nick === "string"));
  assert.equal(GC.readMessages(a, msgs, "s3", false, 0).members[0].uid, undefined);
  GC.removeMember(a, "adm", true, "s1"); assert.equal(a.co.s1, undefined);
});
test("only the admin deletes a whole group; trainer cannot", async () => {
  const { c } = await world();
  const mk = await c("groups/create", "tokE", { name: "مجموعة الإدارة", description: "", track: "python" }); assert.equal(mk.status, 200);
  const l = await c("groups/list", "tokE"); const g = l.data.groups.find(x => x.id === mk.data.id); assert.equal(g.cap, 256); assert.equal(g.ownerName, "الإدارة");
  const tg = await c("groups/create", "tokV", { name: "مجموعة مدرب", description: "", track: "python" }); assert.equal((await c("groups/list", "tokV")).data.groups.find(x => x.id === tg.data.id).cap, 256);
  assert.equal((await c("groups/delete", "tokV", { gid: tg.data.id })).status, 403);
  assert.equal((await c("groups/delete", "tokE", { gid: mk.data.id })).status, 200);
  assert.ok(!(await c("groups/list", "tokE")).data.groups.some(x => x.id === mk.data.id));
});

test("class monitoring: owner only, with the state and attendance of each class", async () => {
  const { c } = await world();
  const mk = await c("sessions/create", "tokV", sess); assert.equal(mk.status, 200);
  const id = mk.data.id;
  assert.equal((await c("admin/sessions", "tokA")).status, 403, "a learner cannot list every class");
  assert.equal((await c("admin/sessions", "tokV")).status, 403, "a trainer cannot either");
  const r = await c("admin/sessions", "tokE"); assert.equal(r.status, 200);
  const row = r.data.sessions.find(x => x.id === id);
  assert.ok(row, "the scheduled class is listed for the owner");
  assert.equal(row.status, "scheduled"); assert.equal(row.ownerName, "سارة أحمد");
  assert.equal(row.durationMin, 60); assert.equal(row.attended, 0);
  assert.ok(!("linkUrl" in row), "the class link is not handed to the console listing");
  const live = SESS_CORE.listAdminSessions({ a: { id: "a", title: "حصة", track: "python", ownerName: "م", startsAt: Date.now() - 60000, durationMin: 60, att: { u1: 1, u2: 2 } }, b: { id: "b", title: "قديمة", track: "python", ownerName: "م", startsAt: Date.now() - 86400000 * 3, durationMin: 60 } }, Date.now());
  assert.deepEqual(live.map(x => [x.id, x.status, x.attended]), [["a", "live", 2]], "a finished class from days ago drops out, a running one is live");
});

test("audit trail: owner only, records the decisions the owner makes", async () => {
  const { c } = await world();
  assert.equal((await c("admin/audit", "tokA")).status, 403, "a learner cannot read the trail");
  assert.equal((await c("admin/audit", "tokV")).status, 403, "a trainer cannot either");
  const first = await c("admin/audit", "tokE");
  assert.equal(first.data.items[0].action, "instructor_application_approved", "the trainer approval is recorded");
  assert.equal(first.data.items[0].targetUid, "uidV");
  assert.equal((await c("admin/guardian-review", "tokE", { target: "uidB", decision: "verified" })).status, 200);
  const r = await c("admin/audit", "tokE"); assert.equal(r.status, 200);
  const row = r.data.items[0];
  assert.equal(row.action, "student_guardian_consent_verified");
  assert.equal(row.targetUid, "uidB"); assert.equal(typeof row.createdAt, "number");
  assert.equal(r.data.items[1].action, "instructor_application_approved", "newest decision first");
  const live = AUDIT.recordAudit([], { action: "contest_saved", actorUid: "a", targetId: "c1" }, 5, "i1");
  assert.equal(live.row.action, "contest_saved"); assert.equal(AUDIT.listAudit(live.log).length, 1);
  const many = []; for (let i = 0; i < 260; i++) AUDIT.recordAudit(many, { action: "x", actorUid: "a" }, i, "i" + i);
  assert.equal(many.length, AUDIT.AUDIT_KEEP, "the trail stays capped");
  assert.equal(AUDIT.listAudit(many)[0].id, "i259", "newest first");
});

test("audit trail: also covers the owner's group and class decisions, never a trainer's own", async () => {
  const { c } = await world();
  const g = await c("groups/create", "tokE", { name: "مجموعة الإدارة", description: "", track: "python" }); assert.equal(g.status, 200);
  assert.equal((await c("groups/archive", "tokE", { gid: g.data.id })).status, 200);
  const mk = await c("sessions/create", "tokV", sess); assert.equal(mk.status, 200);
  assert.equal((await c("sessions/cancel", "tokE", { id: mk.data.id })).status, 200);
  const actions = (await c("admin/audit", "tokE")).data.items.map(x => x.action);
  assert.ok(actions.includes("teacher_group_suspended"), "the group archive is recorded");
  assert.ok(actions.includes("live_class_cancelled_by_admin"), "the class cancellation is recorded");
  const before = actions.length;
  const own = await c("sessions/create", "tokV", sess); assert.equal(own.status, 200);
  assert.equal((await c("sessions/cancel", "tokV", { id: own.data.id })).status, 200);
  assert.equal((await c("admin/audit", "tokE")).data.items.length, before, "a trainer's own action is not an owner decision");
});
