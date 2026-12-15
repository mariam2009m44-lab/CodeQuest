// Admin console for the competitions board. Lives inside #adminContent, which is shown only to the verified admin.
import { auth } from "./firebase-config.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.8.1/firebase-auth.js";
import { academyWorker } from "./academy-api.js";
const root = document.getElementById("cmpAdmin");
const TRACKS = { python: "Python", javascript: "JavaScript", cpp: "C++", java: "Java", web: "ويب" };
const LEVELS = { all: "كل المستويات", beginner: "مبتدئ", basic: "أساسي", intermediate: "متوسط" };
const PHASE = { open: "مفتوحة الآن", soon: "تفتح قريبًا", closed: "انتهت" };
const STATUS = { draft: "مسودة", approved: "معتمدة", archived: "مؤرشفة" };
const REASONS = { invalid: "راجع العنوان والجهة والرابط.", invalid_tracks: "اختر مسارًا واحدًا على الأقل.", invalid_level: "اختر المستوى.", invalid_requires: "راجع شروط الدروس المنجزة.", invalid_flags: "راجع حقلي الرسوم والاعتماد.", invalid_date: "راجع التواريخ (آخر موعد مطلوب).", verified_required: "تاريخ آخر تحقق من الصفحة الرسمية مطلوب ولا يكون في المستقبل.", no_contact_details: "لا تضع أرقام هواتف أو بريدًا في النص.", limit: "وصلت للحد الأقصى." };
let user = null;
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function field(label, input) { const l = el("label", "cmp-field"); l.append(el("span", "", label), input); return l; }
function input(type, name, ph) { const i = el("input"); i.type = type; i.name = name; if (ph) i.placeholder = ph; return i; }
function select(name, map, blank) { const s = el("select"); s.name = name; if (blank) s.append(new Option(blank, "")); for (const [k, v] of Object.entries(map)) s.append(new Option(v, k)); return s; }
const msg = el("p", "cmp-msg"); msg.setAttribute("role", "status");
const list = el("div", "cmp-list"), srcList = el("div", "cmp-list");
// Search and a date over the competitions list, using the copy that is already loaded.
const cmpTools = el("div", "cmp-tools");
const cmpSearch = input("search", "q", "عنوان أو جهة أو حالة"), cmpDay = input("date", "day");
const cmpCount = el("p", "cmp-meta"); cmpCount.setAttribute("role", "status");
cmpTools.append(field("بحث", cmpSearch), field("تاريخ التحقق أو آخر موعد", cmpDay), cmpCount);
let cmpItems = [];
function renderList() {
  const term = cmpSearch.value.trim().toLowerCase(), day = cmpDay.value;
  const shown = cmpItems.filter(c => {
    if (term && !([c.title, c.organizer, STATUS[c.status], c.sourceUrl].join(" ").toLowerCase().includes(term))) return false;
    if (day) { const d = new Date(c.verifiedAt || c.closesAt || ""); if (Number.isNaN(d.getTime())) return false;
      if (new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) !== day) return false; }
    return true;
  });
  cmpCount.textContent = cmpItems.length ? ((term || day) ? ("المعروض: " + shown.length + " من " + cmpItems.length + " مسابقة") : ("الإجمالي: " + cmpItems.length + " مسابقة")) : "";
  list.replaceChildren(...(shown.length ? shown.map(row) : [el("p", "cmp-meta", cmpItems.length ? "مفيش مسابقة مطابقة للبحث." : "لا توجد مسابقات بعد. أضف أول مسابقة من النموذج.")]));
}
let cmpTimer = null;
cmpSearch.addEventListener("input", () => { clearTimeout(cmpTimer); cmpTimer = setTimeout(renderList, 200); });
cmpDay.addEventListener("change", renderList);
const form = el("form", "cmp-form");
const fTitle = input("text", "title", "عنوان المسابقة"), fOrg = input("text", "organizer", "الجهة المنظمة"), fUrl = input("url", "sourceUrl", "https://…");
const fSum = el("textarea"); fSum.name = "summary"; fSum.rows = 3; fSum.maxLength = 600;
const fLevel = select("level", LEVELS, "المستوى المقترح"), fOpen = input("date", "opensAt"), fClose = input("date", "closesAt"), fVer = input("date", "verifiedAt"), fCost = select("cost", { unknown: "الرسوم غير مؤكدة", free: "مجانية (مكتوب في صفحة المنظم)", paid: "برسوم" }), fEnd = select("endorsement", { unconfirmed: "اعتماد الوزارة غير مؤكد", ministry: "معتمدة من الوزارة (مكتوب في مصدر رسمي)", other: "معتمدة من جهة أخرى" }), fEndNote = input("text", "endorsementNote", "من اعتمدها وأين ذُكر (اختياري)");
const fPrep = input("text", "prepNote", "نصيحة تحضير قصيرة (اختياري)"), fAge = input("text", "ageNote", "ملاحظة عن الفئة العمرية كما ينشرها المنظم (اختياري)");
const fEdition = input("text", "edition", "الدورة أو السنة (كما في المصدر، اختياري)"), fRules = el("textarea"), fElig = input("text", "eligibility", "من يحق له المشاركة (كما في المصدر، اختياري)"), fReg = input("text", "registration", "طريقة التسجيل ومواعيده (كما في المصدر، اختياري)"), fPrizes = input("text", "prizes", "الجوائز (كما في المصدر، اختياري)");
fRules.name = "rules"; fRules.rows = 3; fRules.maxLength = 600; fRules.placeholder = "الشروط والقواعد كما في المصدر (اختياري)";
const trackBox = el("div", "cmp-tracks"), reqBox = el("div", "cmp-tracks"), tChecks = {}, rInputs = {};
for (const [k, v] of Object.entries(TRACKS)) {
  const a = el("label", "cmp-check"), c = input("checkbox", "t_" + k); tChecks[k] = c; a.append(c, el("span", "", v)); trackBox.append(a);
  const b = el("label", "cmp-field"), n = input("number", "r_" + k); n.min = "0"; n.max = "200"; n.placeholder = "0"; rInputs[k] = n; b.append(el("span", "", "دروس " + v + " المنجزة"), n); reqBox.append(b);
}
let editId = "";
const submit = el("button", "cmp-btn", "حفظ كمسودة"); submit.type = "submit";
const cancel = el("button", "cmp-btn cmp-ghost", "إلغاء التعديل"); cancel.type = "button"; cancel.hidden = true;
form.append(field("العنوان", fTitle), field("الجهة المنظمة", fOrg), field("رابط الصفحة الرسمية (https)", fUrl), field("وصف قصير", fSum),
  el("p", "cmp-hint", "المسارات"), trackBox, field("المستوى المقترح", fLevel), field("تفتح في (اختياري)", fOpen), field("آخر موعد", fClose), field("تاريخ آخر تحقق من الصفحة الرسمية (مطلوب)", fVer), field("الرسوم", fCost), field("الاعتماد", fEnd), field("ملاحظة الاعتماد", fEndNote),
  el("p", "cmp-hint", "الدروس المنجزة التي تُبنى عليها المطابقة (اتركها فارغة لو مفيش شرط)"), reqBox, field("نصيحة تحضير", fPrep), field("الفئة العمرية (نص المنظم)", fAge), field("الدورة أو السنة", fEdition), field("الشروط والقواعد", fRules), field("من يحق له المشاركة", fElig), field("التسجيل", fReg), field("الجوائز", fPrizes), submit, cancel);
function resetForm() { form.reset(); editId = ""; submit.textContent = "حفظ كمسودة"; cancel.hidden = true; }
cancel.addEventListener("click", resetForm);
function body() {
  return { id: editId || undefined, title: fTitle.value, organizer: fOrg.value, sourceUrl: fUrl.value, summary: fSum.value, level: fLevel.value, opensAt: fOpen.value, closesAt: fClose.value, verifiedAt: fVer.value, cost: fCost.value, endorsement: fEnd.value, endorsementNote: fEndNote.value, prepNote: fPrep.value, ageNote: fAge.value, edition: fEdition.value, rules: fRules.value, eligibility: fElig.value, registration: fReg.value, prizes: fPrizes.value,
    tracks: Object.keys(TRACKS).filter(k => tChecks[k].checked), requires: Object.keys(TRACKS).filter(k => Number(rInputs[k].value) > 0).map(k => ({ track: k, minDone: Number(rInputs[k].value) })) };
}
async function call(path, b) {
  const r = await academyWorker(user, path, b || {});
  if (!r.ok) { msg.textContent = r.unreachable ? "تعذر الوصول للخادم." : (REASONS[r.data && r.data.message] || "تعذر تنفيذ الطلب."); return null; }
  return r.data;
}
form.addEventListener("submit", async e => { e.preventDefault(); const d = await call("admin/competitions/save", body()); if (d) { msg.textContent = "تم الحفظ. الإدخال لا يظهر للمتعلمين إلا بعد اعتماده."; resetForm(); load(); } });
function edit(c) {
  editId = c.id; fTitle.value = c.title; fOrg.value = c.organizer; fUrl.value = c.sourceUrl; fSum.value = c.summary || ""; fLevel.value = c.level; fOpen.value = c.opensAt || ""; fClose.value = c.closesAt; fVer.value = c.verifiedAt || ""; fCost.value = c.cost || "unknown"; fEnd.value = c.endorsement || "unconfirmed"; fEndNote.value = c.endorsementNote || ""; fPrep.value = c.prepNote || ""; fAge.value = c.ageNote || ""; fEdition.value = c.edition || ""; fRules.value = c.rules || ""; fElig.value = c.eligibility || ""; fReg.value = c.registration || ""; fPrizes.value = c.prizes || "";
  const editTracks = Array.isArray(c.tracks) ? c.tracks : [], editReq = Array.isArray(c.requires) ? c.requires : [];
  for (const k of Object.keys(TRACKS)) { tChecks[k].checked = editTracks.includes(k); const r = editReq.find(x => x.track === k); rInputs[k].value = r ? r.minDone : ""; }
  submit.textContent = "حفظ التعديل"; cancel.hidden = false; form.scrollIntoView({ block: "center" });
}
function row(c) {
  const r = el("article", "cmp-row cmp-" + c.status), top = el("div", "cmp-top");
  // One record with a missing field must not take the whole list down with it.
  const tracks = Array.isArray(c.tracks) ? c.tracks : [];
  const trackText = tracks.map(t => TRACKS[t] || t).join("، ") || "كل المسارات";
  top.append(el("strong", "", c.title || "مسابقة"), el("span", "cmp-badge", (STATUS[c.status] || c.status || "مسودة") + " · " + (PHASE[c.phase] || c.phase || "")));
  const meta = el("p", "cmp-meta", (c.organizer || "غير مسجل") + " · آخر موعد " + (c.closesAt || "غير مسجل") + " · آخر تحقق " + (c.verifiedAt || "غير مسجل") + " · " + trackText + (c.origin === "detected" ? " · مقترحة تلقائيًا" : ""));
  const a = el("a", "", "الصفحة الرسمية"); a.href = c.sourceUrl; a.target = "_blank"; a.rel = "noopener noreferrer";
  const acts = el("div", "cmp-actions");
  const btn = (t, f) => { const b = el("button", "cmp-btn cmp-ghost", t); b.type = "button"; b.addEventListener("click", f); acts.append(b); };
  const act = async (decision, ok) => { if (decision === "delete" && !confirm("حذف نهائي؟")) return; if (await call("admin/competitions/review", { id: c.id, decision })) { msg.textContent = ok; load(); } };
  if (c.status !== "approved") btn("اعتماد ونشر", () => act("approve", "تم الاعتماد."));
  if (c.status === "approved") btn("إلغاء النشر", () => act("draft", "رجعت مسودة."));
  if (c.status !== "archived") btn("أرشفة", () => act("archive", "تمت الأرشفة."));
  btn("تعديل", () => edit(c)); btn("حذف", () => act("delete", "تم الحذف."));
  r.append(top, meta, a, acts); return r;
}
function srcRow(s) {
  const r = el("article", "cmp-row"), top = el("div", "cmp-top");
  top.append(el("strong", "", s.name), el("span", "cmp-badge", s.enabled ? "مفعّل" : "متوقف"));
  const a = el("a", "", s.url); a.href = s.url; a.target = "_blank"; a.rel = "noopener noreferrer";
  const res = { never: "لم يُفحص بعد", ok: "آخر فحص ناجح", blocked: "المصدر لا يسمح بالفحص الآلي", failed: "تعذر الفحص" }[s.lastResult] || "لم يُفحص بعد";
  const acts = el("div", "cmp-actions"), del = el("button", "cmp-btn cmp-ghost", "حذف المصدر"); del.type = "button";
  del.addEventListener("click", async () => { if (confirm("حذف هذا المصدر؟") && await call("admin/competitions/source-delete", { id: s.id })) { msg.textContent = "تم حذف المصدر."; load(); } });
  acts.append(del); r.append(top, a, el("p", "cmp-meta", res), acts); return r;
}
const imp = el("button", "cmp-btn cmp-ghost", "استيراد المسابقات الموثقة كمسودات"); imp.type = "button";
imp.addEventListener("click", async () => {
  let seed; try { seed = await (await fetch("data/competitions-verified.json", { cache: "no-store" })).json(); } catch { msg.textContent = "تعذر قراءة ملف المسابقات الموثقة."; return; }
  const have = await call("admin/competitions"); if (!have) return;
  const byKey = new Map((Array.isArray(have.items) ? have.items : []).flatMap(c => [[c.sourceUrl, c], [c.title, c]])); let added = 0;
  for (const it of seed.items || []) { const ex = byKey.get(it.sourceUrl) || byKey.get(it.title); if (ex && ex.status !== "draft") continue; if (await call("admin/competitions/save", ex ? { ...it, id: ex.id } : it)) added++; }
  msg.textContent = added ? "تمت إضافة أو تحديث " + added + " كمسودة. راجع المصدر وتاريخ التحقق ثم اعتمد." : "لا توجد مسابقات موثقة جديدة للاستيراد."; load();
});
const sForm = el("form", "cmp-form cmp-src"), sName = input("text", "name", "اسم الجهة"), sUrl = input("url", "url", "https://صفحة-المسابقات");
const sBtn = el("button", "cmp-btn", "إضافة مصدر"); sBtn.type = "submit"; sForm.append(field("اسم المصدر", sName), field("رابط صفحة المسابقات (https)", sUrl), sBtn);
sForm.addEventListener("submit", async e => { e.preventDefault(); if (await call("admin/competitions/source", { name: sName.value, url: sUrl.value })) { sForm.reset(); msg.textContent = "تمت إضافة المصدر. الفحص الآلي لم يُفعَّل بعد، وأي اقتراح سيصل كمسودة تحتاج موافقة."; load(); } });
async function load() {
  const d = await call("admin/competitions"); if (!d) return;
  cmpItems = d.items || []; renderList();
  const sources = Array.isArray(d.sources) ? d.sources : [];
  srcList.replaceChildren(...(sources.length ? sources.map(srcRow) : [el("p", "cmp-meta", "لا توجد مصادر مضافة.")]));
}
if (root) {
  root.append(msg, el("h3", "", "مسابقات موثقة من صفحات المنظمين"), el("p", "cmp-meta", "تُضاف كمسودات بمصدرها وتاريخ التحقق، ولا تظهر للمتعلمين قبل الاعتماد."), imp, el("h3", "", "إضافة أو تعديل مسابقة"), form, el("h3", "", "المسابقات"), cmpTools, list, el("h3", "", "مصادر المتابعة"), el("p", "cmp-meta", "صفحات رسمية للمنظمين تُضاف من هنا. أي اقتراح مستخرج يظهر كمسودة ولا يُنشر ولا يُرسل لأحد قبل الموافقة."), srcList, sForm);
  onAuthStateChanged(auth, u => { user = u; if (u) load(); });
}
