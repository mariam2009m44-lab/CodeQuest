import { auth, authPersistenceReady } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import { academyWorker } from "./academy-api.js";
import { ACADEMY_DOWN_TEXT } from "./academy-errors.js";

const $ = id => document.getElementById(id);
const TRACKS = { python: "Python", javascript: "JavaScript", cpp: "C++", java: "Java", web: "الويب", ai: "الذكاء الاصطناعي" };
const REASONS = {
  profile_required: "أكمل ملف الطالب أولًا من صفحة التسجيل.", guardian_pending: "ملفك بانتظار تأكيد موافقة ولي الأمر من الإدارة.", trainer_only: "هذه الأداة للمدربين المعتمدين فقط.",
  link_not_allowed: "الرابط غير مدعوم. استخدم Google Meet أو Zoom أو Jitsi أو Teams أو Whereby بصيغة https.", invalid: "راجع البيانات المدخلة.", too_many_sessions: "وصلت للحد الأقصى من الجلسات النشطة.",
  too_many_groups: "وصلت للحد الأقصى من المجموعات.", nickname_required: "اكتب اسمًا مستعارًا من حرفين على الأقل.", already_member: "أنت عضو في هذه المجموعة.", already_pending: "طلبك قيد انتظار موافقة المدرب.",
  not_member: "هذه المجموعة للأعضاء فقط.", muted: "تم كتم الإرسال لك في هذه المجموعة.", slow_down: "انتظر ثانيتين بين الرسائل.", no_links_or_contacts: "لا يمكن إرسال روابط أو أرقام هاتف أو حسابات.",
  too_long: "النص أطول من المسموح.", empty: "اكتب رسالة أولًا.", announce_owner_only: "الإعلانات للمدرب فقط.", group_full: "المجموعة ممتلئة.", not_your_group: "هذه المجموعة ليست لك.", forbidden: "غير مسموح."
};
const state = { user: null, role: "none", sessions: [], groups: [], chatId: "", since: 0, codeId: "", codeV: 0, timers: [] };
const isTrainer = () => state.role === "trainer" || state.role === "admin";

function updateOverview() {
  $("statTrainers").textContent = Array.isArray(state.trainers) ? state.trainers.length : "—";
  $("statGroups").textContent = Array.isArray(state.groups) ? state.groups.length : "—";
  $("statSessions").textContent = Array.isArray(state.sessions) ? state.sessions.length : "—";
  $("statMemberships").textContent = Array.isArray(state.groups) ? state.groups.filter(g => g.role === "owner" || g.role === "member").length : "—";
}
function bindCardSearch(inputId, cardSelector) {
  const input = $(inputId);
  if (!input) return;
  input.addEventListener("input", () => {
    const q = input.value.trim().toLocaleLowerCase("ar");
    document.querySelectorAll(cardSelector).forEach(card => {
      card.hidden = !!q && !String(card.dataset.search || card.textContent).toLocaleLowerCase("ar").includes(q);
    });
  });
}
bindCardSearch("trainerSearch", ".hub-trainer");
bindCardSearch("groupSearch", ".hub-group");


function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function say(node, text, bad) { node.textContent = text || ""; node.classList.toggle("is-error", !!bad); }
async function api(path, body) {
  const r = await academyWorker(state.user, path, body || {});
  if (r.off) throw new Error(ACADEMY_DOWN_TEXT);
  if (r.unreachable) throw new Error("تعذر الاتصال. تحقق من الإنترنت وحاول مرة أخرى.");
  if (!r.ok) throw new Error(REASONS[r.data.message] || "تعذر تنفيذ الطلب. حاول مرة أخرى.");
  return r.data;
}
function trackJoin(a, id) { a.addEventListener("click", () => { api("sessions/attend", { id }).catch(() => {}); }); }
function fmt(ts) { return new Date(ts).toLocaleString("ar-EG", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }); }
function escapeICS(value) { return String(value || "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;"); }
function addSessionToCalendar(session) {
  const start = new Date(session.startsAt), end = new Date(session.startsAt + (Number(session.durationMin) || 60) * 60000);
  const stamp = date => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CodeQuest//Academy//AR", "CALSCALE:GREGORIAN", "BEGIN:VEVENT",
    "UID:" + escapeICS(session.id) + "@codequest", "DTSTAMP:" + stamp(new Date()), "DTSTART:" + stamp(start), "DTEND:" + stamp(end),
    "SUMMARY:" + escapeICS(session.title), "DESCRIPTION:" + escapeICS((session.description || "") + " | المدرّب: " + (session.ownerName || "")),
    "URL:" + String(session.linkUrl || "").replace(/[\\r\\n]/g, ""), "END:VEVENT", "END:VCALENDAR"];
  const blob = new Blob([lines.join("\r\n")], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob), link = document.createElement("a");
  link.href = url; link.download = "CodeQuest-session-" + String(session.id || "event").replace(/[^a-z0-9_-]/gi, "") + ".ics";
  document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function filterSessionCards() {
  const q = ($("sessionSearch")?.value || "").trim().toLocaleLowerCase("ar");
  const range = $("sessionFilter")?.value || "all", now = Date.now();
  const day = new Date(); day.setHours(0, 0, 0, 0);
  const tomorrow = day.getTime() + 86400000, week = now + 7 * 86400000;
  let shown = 0;
  document.querySelectorAll("#sessionList .hub-item").forEach(card => {
    const at = Number(card.dataset.startsAt || 0);
    const text = (card.dataset.search || card.textContent).toLocaleLowerCase("ar");
    const matchesText = !q || text.includes(q);
    const matchesRange = range === "all" || (range === "today" && at >= day.getTime() && at < tomorrow) || (range === "week" && at >= now && at <= week);
    card.hidden = !(matchesText && matchesRange); if (!card.hidden) shown++;
  });
  const empty = $("sessionFilterEmpty"); if (empty) empty.hidden = shown !== 0;
}
$("sessionSearch")?.addEventListener("input", filterSessionCards);
$("sessionFilter")?.addEventListener("change", filterSessionCards);
const TABS = ["trainers", "groups", "chats", "sessions"], TAB_ID = { trainers: "Trainers", groups: "Groups", chats: "Chats", sessions: "Sessions" };
function setTab(name) {
  for (const t of TABS) { const on = t === name; $("pane" + TAB_ID[t]).hidden = !on; $("tab" + TAB_ID[t]).classList.toggle("is-active", on); $("tab" + TAB_ID[t]).setAttribute("aria-selected", String(on)); }
  document.querySelectorAll("#bottomNav button").forEach(b => b.classList.toggle("is-active", b.dataset.tab === name));
  state.tab = name;
  if (name === "trainers") loadTrainers(); else if (name === "sessions") loadSessions(); else loadGroups();
}
for (const t of TABS) $("tab" + TAB_ID[t]).addEventListener("click", () => setTab(t));
document.querySelectorAll("#bottomNav button").forEach(b => b.addEventListener("click", () => { setTab(b.dataset.tab); window.scrollTo({ top: 0, behavior: "smooth" }); }));

// ---------- Trainers ----------
async function loadTrainers() {
  const box = $("trainerList");
  try {
    const d = await api("trainers/list"); state.trainers = d.trainers || []; updateOverview(); box.replaceChildren();
    if (!state.trainers.length) { box.append(el("div", "hub-empty", "لا يوجد مدرّسون معتمدون بعد. يظهر المدرّس هنا بعد أن تعتمده الإدارة.")); return; }
    for (const t of state.trainers) {
      const c = el("article", "hub-card2 hub-trainer"), av = el("span", "hub-avatar"); c.dataset.search = [t.name, ...(t.specialties || []).map(x => TRACKS[x] || x), t.bio || ""].join(" "); avatar(av, t.name);
      c.append(av, el("strong", "", t.name), el("span", "hub-verified", "✓ معتمد"));
      const sp = el("div", "hub-tags"); t.specialties.forEach(x => sp.append(el("span", "hub-pill", TRACKS[x] || x))); c.append(sp);
      c.append(el("small", "", t.groups ? t.groups + " " + (t.groups === 1 ? "مجموعة" : "مجموعات") : "لا توجد مجموعات بعد"));
      const b = el("button", "hub-ghost", "عرض الملف"); b.type = "button"; b.addEventListener("click", () => openTrainer(t)); c.append(b); box.append(c);
    }
  } catch (e) { box.replaceChildren(el("div", "hub-empty", e.message)); }
}
const LEVEL_AR = { beginner: "مبتدئ", basic: "أساسي", intermediate: "متوسط", advanced: "متقدم" };
function openTrainer(t) {
  $("trName").textContent = t.name; $("trSpec").textContent = "التخصصات: " + t.specialties.map(x => TRACKS[x] || x).join("، "); $("trBio").textContent = t.bio || "";
  $("trMeta").textContent = [t.levels.length ? "المستويات: " + t.levels.map(x => LEVEL_AR[x] || x).join("، ") : "", t.ageGroups.length ? "الأعمار: " + t.ageGroups.join("، ") : ""].filter(Boolean).join(" · ");
  $("trGroups").onclick = () => { $("trDlg").close(); state.dirFilter = t.name; setTab("groups"); };
  $("trDlg").showModal();
}
$("trClose").addEventListener("click", () => $("trDlg").close());

// ---------- Sessions ----------
async function loadSessions() {
  const list = $("sessionList");
  try {
    const d = await api("sessions/list"); state.sessions = d.sessions || []; updateOverview();
    list.replaceChildren();
    if (!state.sessions.length) { list.append(el("div", "hub-empty", "لا توجد جلسات قادمة الآن. ستظهر هنا عندما ينشر المدرب موعدًا.")); return; }
    for (const s of state.sessions) {
      const card = el("article", "hub-item");
      card.dataset.startsAt = String(s.startsAt || 0);
      card.dataset.search = [s.title, s.description, s.ownerName, TRACKS[s.track] || s.track].join(" ");
      card.append(el("h3", "", s.title));
      const meta = el("div", "hub-meta"); meta.append(el("span", "hub-pill", TRACKS[s.track] || s.track), el("span", "", fmt(s.startsAt)), el("span", "", s.durationMin + " دقيقة"), el("span", "", "المدرب: " + (s.ownerName || "—"))); if (s.mine) meta.append(el("span", "hub-pill", "ضغطوا انضمام: " + (s.attended || 0)));
      card.append(meta); if (s.description) card.append(el("p", "", s.description));
      const act = el("div", "hub-actions");
      const join = el("a", "hub-btn", "انضم للجلسة"); join.href = s.linkUrl; join.target = "_blank"; join.rel = "noopener noreferrer"; join.style.display = "inline-flex"; join.style.alignItems = "center"; join.style.textDecoration = "none"; trackJoin(join, s.id);
      const code = el("button", "hub-ghost", s.mine || state.role === "admin" ? "كود الجلسة" : "عرض كود المدرب"); code.type = "button"; code.addEventListener("click", () => openCode(s));
      const calendar = el("button", "hub-ghost", "＋ أضف للتقويم"); calendar.type = "button";
      calendar.addEventListener("click", () => addSessionToCalendar(s));
      act.append(join, code, calendar);
      if (s.mine || state.role === "admin") { const c = el("button", "hub-ghost hub-danger", "إلغاء الجلسة"); c.type = "button"; c.addEventListener("click", async () => { if (!confirm("إلغاء هذه الجلسة؟")) return; try { await api("sessions/cancel", { id: s.id }); loadSessions(); } catch (e) { alert(e.message); } }); act.append(c); }
      card.append(act); list.append(card);
    }
  } catch (e) { list.replaceChildren(el("div", "hub-empty", e.message)); }
}
$("sessionForm").addEventListener("submit", async ev => {
  ev.preventDefault(); const f = ev.target, fb = $("sessionFeedback"), b = f.querySelector("button");
  b.disabled = true; say(fb, "");
  try {
    const startsAt = new Date(f.elements.startsAt.value).getTime();
    await api("sessions/create", { title: f.elements.title.value, description: f.elements.description.value, track: f.elements.track.value, durationMin: Number(f.elements.durationMin.value), startsAt, linkUrl: f.elements.linkUrl.value.trim(), groupId: f.elements.groupId.value });
    f.reset(); say(fb, "تم نشر الجلسة."); loadSessions();
  } catch (e) { say(fb, e.message, true); } finally { b.disabled = false; }
});
function stopCode() { clearInterval(state.codeTimer); state.codeId = ""; }
function openCode(s) {
  stopCode(); state.codeId = s.id; state.codeV = 0;
  const own = s.mine || state.role === "admin";
  $("codePanel").hidden = false; $("codeTitle").textContent = "كود: " + s.title; $("codeView").textContent = "";
  $("codeEditor").hidden = !own; $("codePublish").hidden = !own; $("codeLang").hidden = !own; $("codeView").hidden = own;
  $("codeHint").textContent = own ? "اكتب الكود هنا واضغط نشر. يرى الطلاب النسخة المنشورة فقط، للقراءة." : "هذا ما ينشره المدرب أثناء الشرح. يتحدث تلقائيًا، ويمكنك نسخه وتجربته في محرر CodeQuest.";
  say($("codeFeedback"), ""); $("codePanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
  const poll = async () => {
    if (document.hidden || !state.codeId) return;
    try { const d = await api("sessions/code-get", { id: s.id, since: state.codeV }); if (d.changed) { state.codeV = d.v; if (own && !$("codeEditor").value) $("codeEditor").value = d.code || ""; $("codeView").textContent = d.code || ""; } else if (d.v) state.codeV = d.v; } catch {}
  };
  poll(); state.codeTimer = setInterval(poll, 4000);
}
$("codeClose").addEventListener("click", () => { stopCode(); $("codePanel").hidden = true; });
$("codePublish").addEventListener("click", async () => {
  const b = $("codePublish"); b.disabled = true;
  try { await api("sessions/code-put", { id: state.codeId, code: $("codeEditor").value, lang: $("codeLang").value }); say($("codeFeedback"), "تم النشر."); } catch (e) { say($("codeFeedback"), e.message, true); } finally { b.disabled = false; }
});

// ---------- Groups (chat-app layout) ----------
const HUES = [240, 252, 264, 276];
function hue(text) { let h = 0; for (const c of String(text)) h = (h * 31 + c.codePointAt(0)) >>> 0; return HUES[h % HUES.length]; }
function avatar(node, name) { node.textContent = Array.from(String(name).replace(/^نموذج:\s*/, "")).find(c => /[\p{L}\p{N}]/u.test(c)) || "؟"; node.style.background = "hsl(" + hue(name) + " 38% 36%)"; }
const seenKey = gid => "cq-seen:" + gid;
const getSeen = gid => { try { return Number(localStorage.getItem(seenKey(gid))) || 0; } catch { return 0; } };
const setSeen = (gid, at) => { try { if (at > getSeen(gid)) localStorage.setItem(seenKey(gid), String(at)); } catch {} };
function askNick(g) {
  const dlg = $("nickDlg"), f = $("nickForm"), fb = $("nickFeedback"); $("nickGroup").textContent = g.name; f.reset(); say(fb, "");
  f.onsubmit = async ev => { ev.preventDefault(); const b = f.querySelector("button[type=submit]"); b.disabled = true; try { await api("groups/join", { gid: g.id, nick: f.elements.nick.value }); dlg.close(); loadGroups(); loadNext(); } catch (e) { say(fb, e.message, true); } finally { b.disabled = false; } };
  dlg.showModal();
}
$("nickCancel").addEventListener("click", () => $("nickDlg").close());
async function loadGroups() {
  const list = $("groupList"), dir = $("groupDir");
  try {
    const d = await api("groups/list"); state.groups = d.groups || []; updateOverview();
    const sel = $("sessionGroup"); sel.length = 1;
    state.groups.filter(g => g.role === "owner" || state.role === "admin").forEach(g => sel.add(new Option(g.name, g.id)));
    const open = g => g.role === "owner" || g.role === "member" || state.role === "admin";
    // Chats list: only groups the user can open
    list.replaceChildren();
    const mine = state.groups.filter(open);
    if (!mine.length) {
      const e = el("div", "hub-empty", isTrainer() ? "لا توجد محادثات بعد. أنشئ مجموعة من تبويب «المجموعات»." : "لا توجد محادثات بعد. اطلب الانضمام إلى مجموعة من تبويب «المجموعات»، وتظهر هنا بعد موافقة المدرّس.");
      list.append(e);
    }
    for (const g of mine) {
      const row = el("div", "wa-row" + (g.id === state.chatId ? " is-open" : "")); row.dataset.gid = g.id;
      const av = el("span", "wa-avatar"); avatar(av, g.name);
      const body = el("div", "wa-row-body"); body.append(el("strong", "", g.name));
      body.append(el("small", "", [TRACKS[g.track] || g.track, g.members + " عضو", "المدرب: " + (g.ownerName || "—")].join(" · ")));
      row.append(av, body);
      if (g.archived) row.append(el("span", "hub-pill", "مؤرشفة"));
      if (g.lastAt && g.lastAt > getSeen(g.id) && g.id !== state.chatId) { const nb = el("span", "hub-pill hub-new", "جديد"); nb.title = "رسائل جديدة"; row.append(nb); }
      row.tabIndex = 0; row.setAttribute("role", "button"); const go = () => openChat(g); row.addEventListener("click", go); row.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      list.append(row);
    }
    // Directory: every group as a card with its own action
    dir.replaceChildren();
    const flt = $("dirFilter"); flt.hidden = !state.dirFilter; flt.replaceChildren();
    if (state.dirFilter) { flt.append(el("span", "hub-pill", "مجموعات: " + state.dirFilter)); const x = el("button", "hub-ghost", "عرض الكل"); x.type = "button"; x.addEventListener("click", () => { state.dirFilter = ""; loadGroups(); }); flt.append(x); }
    const shown = state.groups.filter(g => !state.dirFilter || g.ownerName === state.dirFilter);
    if (!shown.length) dir.append(el("div", "hub-empty", isTrainer() ? "لم تنشئ مجموعات بعد. أنشئ أول مجموعة لطلابك من النموذج أعلاه." : "لا توجد مجموعات الآن. تظهر هنا مجموعات المدرّسين عندما يفتحونها."));
    for (const g of shown) {
      const c = el("article", "hub-card2 hub-group"), av = el("span", "hub-avatar sq"); c.dataset.search = [g.name, TRACKS[g.track] || g.track, g.ownerName || "", g.description || ""].join(" "); avatar(av, g.name);
      c.append(av, el("strong", "", g.name), el("small", "", (TRACKS[g.track] || g.track) + " · المدرب: " + (g.ownerName || "—")));
      if (g.description) c.append(el("small", "", g.description));
      const capN = g.cap || 256, left = Math.max(0, capN - g.members); c.append(el("small", "hub-seats", g.members + " عضو" + (left ? "" : " · المجموعة ممتلئة")));
      const act = el("div", "hub-actions"); act.style.margin = "8px 0 0";
      if (g.archived) act.append(el("span", "hub-pill", "مؤرشفة"));
      if (open(g)) { const b = el("button", "hub-btn", "افتح المحادثة"); b.type = "button"; b.addEventListener("click", () => { setTab("chats"); openChat(g); }); act.append(b); }
      else if (g.role === "pending") { act.append(el("span", "hub-pill", "بانتظار موافقة المدرب")); const w = el("button", "hub-ghost", "إلغاء الطلب"); w.type = "button"; w.addEventListener("click", async () => { try { await api("groups/remove", { gid: g.id }); loadGroups(); loadNext(); } catch (e) { alert(e.message); } }); act.append(w); }
      else if (state.role === "student") {
        if (g.rejected) act.append(el("span", "hub-pill", "لم يُقبل طلبك"));
        if (left > 0) { const j = el("button", "hub-ghost", g.rejected ? "اطلب مجددًا" : "اطلب الانضمام"); j.type = "button"; j.addEventListener("click", () => askNick(g)); act.append(j); }
      }
      c.append(act); dir.append(c);
    }
  } catch (e) { list.replaceChildren(el("div", "hub-empty", e.message)); dir.replaceChildren(el("div", "hub-empty", e.message)); }
}
$("groupForm").addEventListener("submit", async ev => {
  ev.preventDefault(); const f = ev.target, fb = $("groupFeedback"), b = f.querySelector("button"); b.disabled = true; say(fb, "");
  try { await api("groups/create", { name: f.elements.name.value, description: f.elements.description.value, track: f.elements.track.value }); f.reset(); say(fb, "تم إنشاء المجموعة."); loadGroups(); } catch (e) { say(fb, e.message, true); } finally { b.disabled = false; }
});
function setSub(name) {
  for (const [k, t, p] of [["chat", "stChat", "wpChat"], ["sched", "stSched", "wpSched"], ["work", "stWork", "wpWork"], ["people", "stPeople", "wpPeople"]]) { const on = k === name; $(p).hidden = !on; $(t).classList.toggle("is-active", on); $(t).setAttribute("aria-selected", String(on)); }
}
$("stChat").addEventListener("click", () => setSub("chat")); $("stSched").addEventListener("click", () => setSub("sched")); $("stPeople").addEventListener("click", () => setSub("people")); $("stWork").addEventListener("click", () => { setSub("work"); loadWork(); });
function stopChat() { clearInterval(state.chatTimer); state.chatId = ""; state.lastDay = ""; }
function showChat(on) { $("chat").hidden = !on; $("waEmpty").hidden = on; $("wa").classList.toggle("wa--chat", on); }
async function openChat(g) {
  stopChat(); state.chatId = g.id; state.since = 0; state.chat = g; state.pin = null; setSub("chat"); $("pinned").hidden = true; $("workForm").hidden = true; showChat(true); 
  document.querySelectorAll(".wa-row").forEach(r => r.classList.toggle("is-open", r.dataset.gid === g.id));
  avatar($("chatAvatar"), g.name); $("chatTitle").textContent = g.name; $("chatMeta").textContent = (TRACKS[g.track] || g.track) + " · المدرب: " + (g.ownerName || "—") + " · " + g.members + " عضو";
  $("chatMessages").replaceChildren(); say($("chatFeedback"), ""); $("liveForm").hidden = true;
  const poll = async () => { if (document.hidden || state.chatId !== g.id) return; await refreshChat(); };
  loadGroupSessions(g.id);
  await refreshChat(true); state.chatTimer = setInterval(poll, 5000);
  if (matchMedia("(max-width:860px)").matches) $("chat").scrollIntoView({ block: "start" });
}
async function loadGroupSessions(gid) {
  const box = $("groupSessions");
  try {
    const d = await api("sessions/list"); const mine = (d.sessions || []).filter(s => s.groupId === gid);
    box.replaceChildren();
    if (!mine.length) { box.append(el("div", "hub-empty", "لا توجد جلسات مجدولة لهذه المجموعة.")); return; }
    for (const s of mine) {
      const row = el("div", "wa-session"); const t = el("div", "wa-session-t"); t.append(el("strong", "", (s.kind === "demo" ? "يوم العرض · " : "") + s.title), el("small", "", fmt(s.startsAt) + " · " + s.durationMin + " دقيقة"));
      const act = el("div", "hub-actions"); act.style.margin = 0;
      const j = el("a", "hub-btn", "انضم"); j.href = s.linkUrl; j.target = "_blank"; j.rel = "noopener noreferrer"; trackJoin(j, s.id); act.append(j);
      if (s.mine || state.role === "admin") {
        const at = el("button", "hub-ghost", "الحضور" + (s.attended != null ? " (" + s.attended + ")" : "")); at.type = "button";
        at.addEventListener("click", async () => { try { const r = await api("sessions/attendance", { id: s.id }); alert("ضغط انضمام: " + r.count + (r.names.length ? "\n" + r.names.join("، ") : "")); } catch (e) { alert(e.message); } });
        const c = el("button", "hub-ghost hub-danger", "إلغاء"); c.type = "button"; c.addEventListener("click", async () => { if (!confirm("إلغاء هذه الجلسة؟")) return; try { await api("sessions/cancel", { id: s.id }); loadGroupSessions(gid); } catch (e) { alert(e.message); } });
        act.append(at, c);
      }
      row.append(t, act); box.append(row);
    }
  } catch (e) { box.replaceChildren(el("div", "hub-empty", e.message)); }
}
function pin() {
  const m = state.pin, box = $("pinned"); if (!m) { box.hidden = true; return; }
  box.hidden = false; box.replaceChildren(el("b", "", "📌 آخر إعلان"));
  const parts = m.text.split(/\s+/), last = parts[parts.length - 1] || ""; const sp = el("span", "");
  if (/^https:\/\/\S+$/i.test(last)) { parts.pop(); sp.append(parts.join(" ") + " "); const a = el("a", "", "فتح الرابط"); a.href = last; a.target = "_blank"; a.rel = "noopener noreferrer"; sp.append(a); } else sp.textContent = m.text;
  box.append(sp);
}
function dayLabel(ts) { const d = new Date(ts), t = new Date(); const same = (a, b) => a.toDateString() === b.toDateString(); const y = new Date(t); y.setDate(t.getDate() - 1); return same(d, t) ? "اليوم" : same(d, y) ? "أمس" : d.toLocaleDateString("ar-EG", { day: "numeric", month: "long" }); }
async function refreshChat(first) {
  const box = $("chatMessages");
  try {
    const d = await api("groups/read", { gid: state.chatId, since: state.since });
    const owner = d.role === "owner" || d.role === "admin" || d.role === "co";
    $("annLabel").hidden = !owner; $("liveBtn").hidden = !owner; $("archiveBtn").hidden = !owner;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    for (const m of d.items) {
      state.since = Math.max(state.since, m.at); setSeen(state.chatId, m.at);
      const dl = dayLabel(m.at); if (dl !== state.lastDay) { state.lastDay = dl; box.append(el("div", "wa-day", dl)); }
      const row = el("div", "hub-msg " + (m.kind === "ann" ? "ann" : m.mine ? "mine" : "other"));
      row.dataset.id = m.id;
      { const who = el("b", "", (m.kind === "ann" ? "📢 إعلان · " : "") + m.nick + (m.mine ? " (أنت)" : "") + (m.role === "trainer" ? " · المدرب" : m.role === "admin" ? " · الإدارة" : m.role === "supervisor" ? " · مشرف" : "")); if (m.kind !== "ann") who.style.color = "hsl(" + hue(m.nick) + " 70% 78%)"; row.append(who); }
      const body = el("span", "wa-text"); if (m.kind === "ann" && /^https?:\/\/\S+$/i.test(m.text.split(/\s+/).pop() || "")) { const parts = m.text.split(/\s+/); const url = parts.pop(); body.append(parts.join(" ") + " "); const a = el("a", "", "فتح الرابط"); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; body.append(a); } else body.textContent = m.text;
      row.append(body); const meta = el("small", "", new Date(m.at).toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" })); row.append(meta);
      if (!m.mine && d.role === "member") { const r = el("button", "", "إبلاغ"); r.type = "button"; r.addEventListener("click", async () => { try { await api("groups/report", { gid: state.chatId, mid: m.id }); r.textContent = "تم الإبلاغ"; r.disabled = true; } catch (e) { alert(e.message); } }); meta.append(r); }
      if (owner || m.mine) { const x = el("button", "", "حذف"); x.type = "button"; x.addEventListener("click", async () => { try { await api("groups/delete-msg", { gid: state.chatId, mid: m.id }); row.remove(); } catch (e) { alert(e.message); } }); meta.append(x); }
      box.append(row);
      if (m.kind === "ann") state.pin = m;
    }
    if (!box.querySelector(".hub-msg")) { if (!box.querySelector(".wa-hint")) box.append(el("div", "wa-hint", d.role === "member" ? "لا توجد رسائل بعد. اكتب أول رسالة لتبدأ المحادثة." : "لا توجد رسائل بعد. انشر إعلانًا (فعّل خانة «إعلان») ليظهر مثبتًا للجميع.")); } else { const h = box.querySelector(".wa-hint"); if (h) h.remove(); }
    pin();
    if (first || near) box.scrollTop = box.scrollHeight;
    renderManage(d, owner);
  } catch (e) { say($("chatFeedback"), e.message, true); }
}
function renderManage(d, owner) {
  ensureDelete(); const ob = $("ownerBox"), p = $("pendingList"), m = $("memberList"); ob.replaceChildren(); p.replaceChildren(); m.replaceChildren();
  const g = state.chat || {};
  const t = el("div", "hub-person"); t.append(el("span", "", (g.ownerName || "المدرب")), el("span", "hub-pill", "المدرب")); ob.append(t);
  $("pendingBox").hidden = !owner || !d.pending.length;
  for (const x of d.pending) {
    const row = el("div", "hub-person"); row.append(el("span", "", x.nick));
    const a = el("div", "hub-actions"); a.style.margin = 0;
    for (const [lab, dec] of [["قبول", "approve"], ["رفض", "reject"]]) { const b = el("button", dec === "approve" ? "hub-btn" : "hub-ghost", lab); b.type = "button"; b.addEventListener("click", async () => { try { await api("groups/review", { gid: state.chatId, target: x.uid, decision: dec }); refreshChat(); } catch (e) { alert(e.message); } }); a.append(b); }
    row.append(a); p.append(row);
  }
  state.pending = d.pending;
  $("leaveBtn").hidden = d.role !== "member" && d.role !== "co";
  if (!d.members.length) m.append(el("p", "hub-hint", "لا يوجد أعضاء بعد."));
  for (const x of d.members) {
    const row = el("div", "hub-person"); row.append(el("span", "", x.nick + (x.co ? " · مشرف" : "") + (x.muted ? " (مكتوم)" : "")));
    if (owner) {
      const a = el("div", "hub-actions"); a.style.margin = 0;
      const mu = el("button", "hub-ghost", x.muted ? "إلغاء الكتم" : "كتم"); mu.type = "button"; mu.addEventListener("click", async () => { try { await api("groups/mute", { gid: state.chatId, target: x.uid, on: !x.muted }); refreshChat(); } catch (e) { alert(e.message); } });
      const rm = el("button", "hub-ghost hub-danger", "إزالة"); rm.type = "button"; rm.addEventListener("click", async () => { if (!confirm("إزالة " + x.nick + " من المجموعة؟")) return; try { await api("groups/remove", { gid: state.chatId, target: x.uid }); refreshChat(); } catch (e) { alert(e.message); } });
      a.append(mu, rm);
      if ((d.role === "owner" || d.role === "admin")) { const co = el("button", "hub-ghost", x.co ? "إلغاء الإشراف" : "تعيين مشرف"); co.type = "button"; co.addEventListener("click", async () => { try { await api("groups/co", { gid: state.chatId, target: x.uid, on: !x.co }); refreshChat(); } catch (e) { alert(e.message); } }); a.append(co); }
      row.append(a);
    } else row.append(el("span", "hub-pill", "طالب"));
    m.append(row);
  }
}
function ensureDelete() {
  if (state.role === "admin" && !$("delGroupBtn")) { const dg = el("button", "hub-ghost hub-danger", "حذف المجموعة نهائيًا"); dg.id = "delGroupBtn"; dg.type = "button"; dg.addEventListener("click", async () => { if (!confirm("حذف المجموعة ورسائلها وواجباتها نهائيًا؟ لا يمكن التراجع.")) return; try { await api("groups/delete", { gid: state.chatId }); $("chatClose").click(); loadGroups(); loadNext(); } catch (e) { alert(e.message); } }); $("leaveBtn").after(dg); }
}
$("leaveBtn").addEventListener("click", async () => { if (!confirm("مغادرة هذه المجموعة؟ يمكنك طلب الانضمام مرة أخرى لاحقًا.")) return; try { await api("groups/remove", { gid: state.chatId }); $("chatClose").click(); loadGroups(); loadNext(); } catch (e) { alert(e.message); } });
$("acceptAll").addEventListener("click", async () => {
  const b = $("acceptAll"); b.disabled = true;
  try { for (const x of state.pending || []) await api("groups/review", { gid: state.chatId, target: x.uid, decision: "approve" }); await refreshChat(); } catch (e) { alert(e.message); } finally { b.disabled = false; }
});
$("chatForm").addEventListener("submit", async ev => {
  ev.preventDefault(); const input = $("chatInput"), b = ev.target.querySelector("button"); b.disabled = true;
  try { await api("groups/post", { gid: state.chatId, text: input.value, kind: $("annCheck").checked ? "ann" : "msg" }); input.value = ""; $("annCheck").checked = false; say($("chatFeedback"), ""); await refreshChat(true); }
  catch (e) { say($("chatFeedback"), e.message, true); } finally { b.disabled = false; input.focus(); }
});
$("chatClose").addEventListener("click", () => { stopChat(); showChat(false); loadGroups(); });
$("liveBtn").addEventListener("click", () => { $("liveForm").hidden = !$("liveForm").hidden; });
$("liveCancel").addEventListener("click", () => { $("liveForm").hidden = true; });
$("liveForm").addEventListener("submit", async ev => {
  ev.preventDefault(); const f = ev.target, fb = $("liveFeedback"), b = f.querySelector("button[type=submit]"); b.disabled = true; say(fb, "");
  try {
    const title = f.elements.title.value.trim(), link = f.elements.linkUrl.value.trim(), g = state.chat;
    const kind = f.elements.kind.value === "demo" ? "demo" : "lesson", w = f.elements.when.value ? new Date(f.elements.when.value).getTime() : 0, later = w && w > Date.now() + 120000;
    await api("sessions/create", { title, description: "", track: g.track || "python", durationMin: 60, startsAt: later ? w : Date.now() + 60000, linkUrl: link, groupId: g.id, kind });
    await api("groups/post", { gid: g.id, text: (kind === "demo" ? "يوم العرض: " : "جلسة مباشرة: ") + title + (later ? " (" + fmt(w) + ") " : " ") + link, kind: "ann" });
    f.reset(); f.hidden = true; say(fb, ""); await refreshChat(true); loadGroupSessions(g.id);
  } catch (e) { say(fb, e.message, true); } finally { b.disabled = false; }
});
async function loadWork() {
  const box = $("workList"), gid = state.chatId; if (!gid) return;
  try {
    const d = await api("assignments/list", { gid }); box.replaceChildren(); const boss = d.role === "owner" || d.role === "admin";
    $("workBtn").hidden = d.role !== "owner" && d.role !== "admin";
    if (!d.items.length) { box.append(el("div", "hub-empty", "لا توجد واجبات بعد.")); return; }
    for (const a of d.items) {
      const row = el("div", "wa-session"); const t = el("div", "wa-session-t"); t.append(el("strong", "", a.title));
      if (a.text) t.append(el("small", "", a.text));
      if (a.due) t.append(el("small", "", "التسليم: " + new Date(a.due).toLocaleDateString("ar-EG")));
      const act = el("div", "hub-actions"); act.style.margin = 0;
      if (boss) {
        const c = el("span", "hub-pill", "أنجز " + a.doneCount + " من " + a.memberCount); act.append(c);
        if (a.doneNames && a.doneNames.length) t.append(el("small", "", "أنجزه: " + a.doneNames.join("، ")));
        const x = el("button", "hub-ghost hub-danger", "حذف"); x.type = "button"; x.addEventListener("click", async () => { if (!confirm("حذف هذا الواجب؟")) return; try { await api("assignments/delete", { gid, id: a.id }); loadWork(); } catch (e) { alert(e.message); } }); act.append(x);
      } else {
        const b = el("button", a.done ? "hub-ghost" : "hub-btn", a.done ? "✓ تم الإنجاز" : "تم الإنجاز"); b.type = "button";
        b.addEventListener("click", async () => { try { await api("assignments/mark", { gid, id: a.id, on: !a.done }); loadWork(); } catch (e) { alert(e.message); } }); act.append(b);
      }
      row.append(t, act); box.append(row);
    }
  } catch (e) { box.replaceChildren(el("div", "hub-empty", e.message)); }
}
$("workBtn").addEventListener("click", () => { $("workForm").hidden = !$("workForm").hidden; });
$("workCancel").addEventListener("click", () => { $("workForm").hidden = true; });
$("workForm").addEventListener("submit", async ev => {
  ev.preventDefault(); const f = ev.target, fb = $("workFeedback"), b = f.querySelector("button[type=submit]"); b.disabled = true; say(fb, "");
  try {
    const due = f.elements.due.value ? new Date(f.elements.due.value + "T23:59:00").getTime() : 0;
    await api("assignments/create", { gid: state.chatId, title: f.elements.title.value.trim(), text: f.elements.text.value.trim(), due });
    f.reset(); f.hidden = true; loadWork();
  } catch (e) { say(fb, e.message, true); } finally { b.disabled = false; }
});
$("archiveBtn").addEventListener("click", async () => { if (!confirm("أرشفة المجموعة؟ لن يتمكن الأعضاء من المراسلة.")) return; try { await api("groups/archive", { gid: state.chatId }); $("chatClose").click(); } catch (e) { alert(e.message); } });

// ---------- Next step: one clear instruction per role and state ----------
function step(title, text, links) {
  const box = $("nextStep"); box.replaceChildren(el("span", "ns-kicker", "الخطوة التالية"), el("h2", "", title), el("p", "", text));
  const a = el("div", "hub-actions"); a.style.margin = "10px 0 0";
  for (const [lab, href, primary] of links || []) { const l = el("a", primary ? "hub-btn" : "hub-ghost", lab); l.href = href; l.style.textDecoration = "none"; l.style.display = "inline-flex"; l.style.alignItems = "center"; a.append(l); }
  if (links && links.length) box.append(a); box.hidden = false;
}
function loadNext() {
  const gd = document.querySelector(".cq-start-guide"); if (gd) gd.hidden = !!state.user && state.role !== "none"; $("hubState").hidden = !!state.user;
  const r = state.role, gs = state.groups || [];
  if (!state.user) return step("سجّل الدخول", "الأكاديمية مجانية. أنشئ حسابًا أو سجّل الدخول لتبدأ.", [["تسجيل الدخول", "login.html?next=academy-hub.html", true], ["إنشاء حساب", "signup.html", false]]);
  if (r === "none") return step("أكمل التسجيل", "اختر دورك: طالب يتعلم مع مدرب، أو مدرب ينشئ مجموعات وجلسات. بعد التسجيل تُفتح هذه الصفحة بالكامل.", [["أكمل التسجيل", "academy-registration.html", true], ["اختبار تحديد المستوى", "placement.html", false]]);
  if (r === "student_pending") return step("بانتظار تأكيد ولي الأمر", "ملفك محفوظ. تؤكد الإدارة موافقة ولي الأمر ثم تفتح المجموعات والجلسات. في الأثناء يمكنك التعلم في المنصة.", [["مساحة التعلّم", "dashboard.html", true], ["اختبار تحديد المستوى", "placement.html", false]]);
  if (r === "applicant_pending") return step("طلب المدرب قيد المراجعة", "تراجع الإدارة طلبك. لا يلزمك شيء الآن. يمكنك إكمال ملف طالب من صفحة التسجيل.", [["صفحة التسجيل", "academy-registration.html", false]]);
  if (String(r).startsWith("applicant_")) return step("لم يُقبل الطلب", "يمكنك التسجيل كطالب من صفحة التسجيل.", [["صفحة التسجيل", "academy-registration.html", true]]);
  if (r === "admin") return step("أنت في وضع الإدارة", "راجع طلبات المدربين وموافقات أولياء الأمور والبلاغات من لوحة الإدارة.", [["لوحة الإدارة", "academy-admin.html", true]]);
  if (r === "trainer") {
    const mine = gs.filter(g => g.role === "owner");
    if (!mine.length) return step("أنشئ مجموعتك الأولى", "من تبويب «المجموعات» أنشئ مجموعة، وسيرسل الطلاب طلبات انضمام تقبلها أنت.", []);
    return step("أدر مجموعتك", "افتح مجموعتك: انشر إعلانًا في «المحادثة»، وحدد موعدًا في «الجدول»، وأضف واجبًا، ثم اقبل طلبات الانضمام من «الأعضاء».", []);
  }
  const member = gs.filter(g => g.role === "member"), pend = gs.filter(g => g.role === "pending");
  if (member.length) return step("افتح محادثة مجموعتك", "من تبويب «المحادثات» تابع إعلانات المدرب في «المحادثة»، وموعد الجلسة في «الجدول»، وواجباتك في «الواجبات».", []);
  if (pend.length) return step("طلبك بانتظار المدرب", "يقبل المدرب طلبك قريبًا فتظهر مجموعتك هنا. يمكنك إلغاء الطلب وتجربة مجموعة أخرى.", []);
  if (gs.some(g => g.rejected)) return step("لم يُقبل طلبك", "لم يقبل المدرب الطلب هذه المرة، وقد تكون المجموعة ممتلئة. جرّب مجموعة أخرى من تبويب «المجموعات»، أو اطلب مجددًا.", []);
  return step("انضم إلى مجموعة", "تصفح «المدرّسون» ثم افتح تبويب «المجموعات»، اختر مجموعة مناسبة لمسارك، واضغط «اطلب الانضمام» بلقب تختاره (دون اسمك الحقيقي).", [["اختبار تحديد المستوى", "placement.html", false]]);
}

// ---------- Boot ----------
await authPersistenceReady;
onAuthStateChanged(auth, async user => {
  state.user = user; const st = $("hubState"); loadNext();
  if (!user) { st.textContent = "سجّل الدخول لمشاهدة الجلسات والمجموعات. "; const a = el("a", "", "تسجيل الدخول"); a.href = "login.html?next=academy-hub.html"; st.append(a); $("hubBody").hidden = true; return; }
  try {
    const d = await api("my-role"); state.role = d.role; loadNext();
    const reg = () => { st.textContent = ""; const a = el("a", "", "صفحة التسجيل"); a.href = "academy-registration.html"; return a; };
    if (state.role === "student_pending") { st.textContent = "ملفك محفوظ وبانتظار تأكيد موافقة ولي الأمر من الإدارة. بعدها تفتح الجلسات والمجموعات."; $("hubBody").hidden = true; return; }
    if (state.role === "none" || String(state.role).startsWith("applicant_")) {
      const a = reg(); st.append(state.role === "applicant_pending" ? "طلبك كمدرب قيد المراجعة. يمكنك أيضًا إكمال ملف الطالب من " : "أكمل التسجيل أولًا كطالب أو مدرب من ", a, "."); $("hubBody").hidden = true; return;
    }
    st.textContent = state.role === "admin" ? "أنت في وضع الإدارة." : state.role === "trainer" ? "أهلًا بك أيها المدرب المعتمد." : "ملفك مفعّل. اختر جلسة أو مجموعة.";
    $("hubBody").hidden = false; $("bottomNav").hidden = false; $("sessionCreate").hidden = !isTrainer(); $("groupCreate").hidden = !isTrainer();
    await loadGroups(); loadNext(); setTab(state.groups.some(g => g.role === "owner" || g.role === "member") ? "chats" : "trainers");
  } catch (e) { st.hidden = false; st.textContent = e.message; $("hubBody").hidden = true; }
});
