// Learner page for suggested competitions. Matching uses the learner's own completed lessons per track, never age.
import { requireUser, getLessonProgress } from "./auth.js";
import { academyWorker } from "./academy-api.js";
import { authPersistenceReady } from "./firebase-config.js";
const TRACKS = { python: "Python", javascript: "JavaScript", cpp: "C++", java: "Java", web: "ويب" };
const LEVELS = { all: "كل المستويات", beginner: "مبتدئ", basic: "أساسي", intermediate: "متوسط" };
const PHASE = { open: "مفتوحة الآن", soon: "تفتح قريبًا", closed: "انتهت" };
const listEl = document.getElementById("list");
let items = [], done = null, filter = "live";
const FILTERS = { live: c => c.phase !== "closed", all: () => true, open: c => c.phase === "open", soon: c => c.phase === "soon", closed: c => c.phase === "closed", free: c => c.cost === "free", ministry: c => c.endorsement === "ministry" };
function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
function missing(c) { return c.requires.filter(r => (done[r.track] || 0) < r.minDone).map(r => ({ track: r.track, need: r.minDone - (done[r.track] || 0) })); }
function card(c) {
  const a = el("article", "card" + (c.phase === "closed" ? " closed" : "")), top = el("div", "row");
  top.append(el("h2", "", c.title), el("span", "badge " + c.phase, PHASE[c.phase]));
  const when = c.phase === "soon" ? "تفتح في " + c.opensAt + " · آخر موعد " + c.closesAt : (c.phase === "closed" ? "انتهت في " + c.closesAt : "آخر موعد " + c.closesAt);
  const tags = el("p", "meta"); tags.append(el("span", "badge " + (c.cost === "free" ? "open" : ""), c.cost === "free" ? "مجانية حسب المنظم" : c.cost === "paid" ? "برسوم" : "الرسوم غير مؤكدة"), document.createTextNode(" "), el("span", "badge " + (c.endorsement === "ministry" ? "open" : ""), c.endorsement === "ministry" ? "معتمدة من الوزارة" : c.endorsement === "other" ? "معتمدة من جهة أخرى" : "اعتماد الوزارة غير مؤكد")); if (c.endorsementNote) tags.append(document.createTextNode(" " + c.endorsementNote));
  a.append(top, tags, el("p", "meta", c.organizer + " · " + when + " · " + c.tracks.map(t => TRACKS[t]).join("، ") + " · مستوى مقترح: " + LEVELS[c.level]));
  if (c.summary) a.append(el("p", "sum", c.summary));
  if (c.ageNote) a.append(el("p", "meta", "الفئة العمرية كما ينشرها المنظم: " + c.ageNote));
  const NA = "غير مذكور في المصدر الرسمي";
  const det = el("details", "det"), sm = el("summary", "", "التفاصيل الكاملة"); det.append(sm);
  [["الدورة", c.edition], ["الجهة المنظمة", c.organizer], ["الشروط والقواعد", c.rules], ["من يحق له المشاركة", c.eligibility], ["الفئة العمرية", c.ageNote], ["التسجيل", c.registration], ["الجوائز", c.prizes], ["الرسوم", c.cost === "free" ? "مجانية حسب المنظم" : c.cost === "paid" ? "برسوم" : ""]]
    .forEach(([k, v]) => { const r = el("p", "meta"); r.append(el("b", "", k + ": "), document.createTextNode(v || NA)); det.append(r); });
  a.append(det);
  if (c.phase !== "closed") {
    const m = done ? missing(c) : null, fit = el("div", "fit");
    if (!done) { fit.className = "fit"; fit.textContent = "تعذر قراءة تقدمك الآن، راجع شروط المسابقة في صفحتها الرسمية."; }
    else if (!m.length) { fit.classList.add("ready"); fit.textContent = c.requires.length ? "مناسبة لك: أنجزت الدروس التي تبني عليها هذه المسابقة." : "لا تحتاج دروسًا محددة من المنصة، راجع شروطها في الصفحة الرسمية."; }
    else {
      fit.classList.add("wait"); fit.append(document.createTextNode("لسه بدري عليها. تعلّم الأول: "));
      m.forEach((x, i) => { const l = el("a", "", "أنجز " + x.need + " درس في " + TRACKS[x.track]); l.href = x.track === "web" ? "languages.html" : "course-path.html?lang=" + x.track; if (i) fit.append(document.createTextNode("، ")); fit.append(l); });
    }
    a.append(fit);
    if (c.prepNote) a.append(el("p", "meta", "تحضير: " + c.prepNote));
  }
  a.append(el("p", "meta", "آخر تحقق من الصفحة الرسمية: " + c.verifiedAt));
  const o = el("a", "official", "الصفحة الرسمية للمنظم"); o.href = c.sourceUrl; o.target = "_blank"; o.rel = "noopener noreferrer"; a.append(o);
  return a;
}
function render() {
  const shown = items.filter(FILTERS[filter] || FILTERS.all);
  if (done) shown.sort((x, y) => (x.phase === "closed") - (y.phase === "closed") || (missing(x).length > 0) - (missing(y).length > 0));
  listEl.replaceChildren(...(shown.length ? shown.map(card) : [el("p", "empty", items.length ? "لا توجد مسابقات في هذا التصنيف." : "لا توجد مسابقات معتمدة حاليًا. نضيف المسابقات بعد مراجعتها، فعُد قريبًا.")]));
}
document.querySelectorAll(".chip").forEach(b => b.addEventListener("click", () => { filter = b.dataset.f; document.querySelectorAll(".chip").forEach(x => x.setAttribute("aria-pressed", String(x === b))); render(); }));
(async () => {
  let user; try { user = await requireUser(); } catch (e) {
    const msg = el("p", "status", "سجّل الدخول لعرض المسابقات المناسبة لك. "), a = el("a", "", "تسجيل الدخول");
    a.href = "login.html?next=competitions.html"; msg.append(a);
    // The technical reason line is for support screenshots only: add ?diag=1 to the URL to see it.
    const diag = new URLSearchParams(location.search).get("diag") === "1";
    if (!diag) { listEl.replaceChildren(msg); return; }
    // No personal data here: host, storage state and the session error only.
    let store = "ok"; try { localStorage.setItem("cq_probe", "1"); localStorage.removeItem("cq_probe"); } catch { store = "blocked"; }
    let persist = "ok"; try { if ((await authPersistenceReady) === false) persist = "failed"; } catch { persist = "failed"; }
    const standalone = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
    const why = el("p", "meta", "سبب تقني: لا توجد جلسة دخول محفوظة على هذا العنوان (" + location.host + ") · التخزين: " + store + " · حفظ الجلسة: " + persist + " · تطبيق مثبّت: " + (standalone ? "نعم" : "لا") + " · الخطأ: " + String((e && (e.code || e.message)) || "").slice(0, 80));
    why.dir = "ltr"; listEl.replaceChildren(msg, why); return;
  }
  const r = await academyWorker(user, "competitions/list", {});
  if (!r.ok) { listEl.replaceChildren(el("p", "status", r.unreachable ? "تعذر الوصول للخادم. جرّب مرة أخرى بعد قليل." : "المسابقات غير متاحة الآن. جرّب لاحقًا.")); return; }
  items = r.data.items || [];
  try {
    const counts = {};
    await Promise.all(["python", "javascript", "cpp", "java"].map(async l => { counts[l] = (await getLessonProgress(l)).length; }));
    done = counts;
  } catch { done = null; }
  render();
})();
