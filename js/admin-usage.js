// Renders aggregate usage counters (owner dashboard). Plain DOM, inline SVG, no library, no personal data.
const NS = "http://www.w3.org/2000/svg";
const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
const nf = new Intl.NumberFormat("ar-EG");
const LANG = { python: "بايثون", js: "جافاسكريبت", javascript: "جافاسكريبت", cpp: "C++", java: "جافا" };
const GAME = { bug: "صائد الأخطاء", build: "ابنِ الكود", "image-puzzle": "أحجية الصورة", match: "مطابقة", memory: "الذاكرة", quiz: "الاختبار", speed: "السرعة" };
const lessonLabel = n => { const p = n.split("-"); return (LANG[p[0]] || p[0]) + " · " + p.slice(1).join("-"); };
const lbl = d => { const [, m, dd] = d.split("-"); return dd + "/" + m; };
// A counter the Worker did not send is shown as unrecorded, never as a made-up number.
function stat(label, value, hint) { const c = el("div", "usage-stat"); const n = Number(value); const shown = Number.isFinite(n) ? nf.format(n) : "غير مسجل"; c.append(el("span", "", label), el("strong", "", shown)); if (hint) c.append(el("small", "", hint)); return c; }
function chart(days) {
  const W = 600, H = 170, pad = 28, max = Math.max(1, ...days.map(d => d.active));
  const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "usage-chart"); svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "حسابات نشطة كل يوم خلال آخر " + days.length + " يومًا");
  const bw = (W - pad * 2) / days.length;
  days.forEach((d, i) => {
    const h = Math.round((d.active / max) * (H - pad * 2));
    const r = document.createElementNS(NS, "rect"); r.setAttribute("x", pad + i * bw + 1); r.setAttribute("y", H - pad - h); r.setAttribute("width", Math.max(2, bw - 2)); r.setAttribute("height", Math.max(h, d.active ? 2 : 1)); r.setAttribute("rx", 2);
    r.setAttribute("class", d.active ? "on" : "off"); const t = document.createElementNS(NS, "title"); t.textContent = lbl(d.day) + ": " + nf.format(d.active); r.append(t); svg.append(r);
  });
  [[0, days[0]], [days.length - 1, days[days.length - 1]]].forEach(([i, d]) => { const t = document.createElementNS(NS, "text"); t.setAttribute("x", pad + i * bw + bw / 2); t.setAttribute("y", H - 4); t.setAttribute("text-anchor", i ? "end" : "start"); t.textContent = lbl(d.day); svg.append(t); });
  return svg;
}
function bars(title, rows, nameOf) {
  const box = el("div", "usage-block"); box.append(el("h3", "", title));
  if (!rows.length) { box.append(el("p", "admin-empty", "لا توجد بيانات بعد.")); return box; }
  const max = Math.max(...rows.map(r => r.count));
  for (const r of rows) { const row = el("div", "usage-row"); const bar = el("i"); bar.style.width = Math.max(4, Math.round(r.count / max * 100)) + "%"; row.append(el("span", "", nameOf(r.name)), el("b", "", nf.format(r.count)), bar); box.append(row); }
  return box;
}
export function renderUsage(root, data) {
  root.replaceChildren();
  const days = data.days || []; if (!days.length) return;
  const sum = (a, f) => a.reduce((s, d) => s + f(d), 0);
  const today = days[days.length - 1], y = days[days.length - 2] || { active: 0 };
  const w7 = days.slice(-7);
  const grid = el("div", "usage-stats");
  grid.append(stat("نشطون اليوم", today.active, "أمس: " + nf.format(y.active)), stat("أيام نشاط في آخر ٧ أيام", sum(w7, d => d.active), "الحساب الواحد بيتعدّ في كل يوم دخل فيه، فمش عدد أشخاص"), stat("مرات إكمال درس (٣٠ يومًا)", sum(days, d => Object.values(d.lessons).reduce((a, b) => a + b, 0)), "بتتعدّ كل مرة يتكمل فيها درس"), stat("شهادات اتصدرت من الخريطة (٣٠ يومًا)", sum(days, d => Object.entries(d.pages || {}).filter(([k]) => k.startsWith("cert-")).reduce((a, [, v]) => a + v, 0)), "بتتعدّ مرة واحدة وقت الإصدار، مش فتح صفحة الشهادة"), stat("أجهزة جديدة (٣٠ يومًا)", sum(days, d => d.newDevices), "أول فتح على الجهاز")
    , ...(typeof data.total === "number" ? [stat("إجمالي من دخلوا منذ بدء العدّ", data.total, data.capped ? "وصل الحد (" + nf.format(data.maxAccounts) + ")، الأعداد الأعلى لا تُحصى" : "حسابات مختلفة"), stat("دخلوا لأول مرة اليوم", today.joined || 0, "حسابات جديدة")] : []));
  const cw = el("div", "usage-block"); cw.append(el("h3", "", "الحسابات النشطة يوميًا (آخر ٣٠ يومًا)"), chart(days));
  const lessonTotals = {}; days.forEach(d => Object.entries(d.lessons).forEach(([k, v]) => { const l = k.split("-")[0]; lessonTotals[l] = (lessonTotals[l] || 0) + v; }));
  const byLang = Object.entries(lessonTotals).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  const cols = el("div", "usage-cols");
  cols.append(bars("الدروس حسب اللغة", byLang, n => LANG[n] || n), bars("أكثر الدروس إنجازًا", data.topLessons || [], lessonLabel), bars("الألعاب الأكثر فتحًا", data.topGames || [], n => GAME[n] || n));
  const note = el("p", "usage-note", "العدّ يبدأ من " + (data.since ? lbl(data.since) + "/" + data.since.slice(0, 4) : "اليوم") + " ولا يشمل ما قبله. الأرقام عدّادات مجمّعة: لا أسماء ولا بريد ولا معرّفات، و«نشط» يعني حسابًا فتح المنصة مرة على الأقل في ذلك اليوم.");
  const hb = el("div", "usage-block"); hb.append(el("h3", "", "كم واحد أنجز كام درس (عدد الحسابات)"));
  if (Array.isArray(data.hist) && data.total) { const mx = Math.max(1, ...data.hist.map(h => h.count)); for (const h of data.hist) { const row = el("div", "usage-row"); const bar = el("i"); bar.style.width = Math.max(h.count ? 4 : 0, Math.round(h.count / mx * 100)) + "%"; row.append(el("span", "", h.label === "0" ? "لم ينجز درسًا" : h.label + " دروس"), el("b", "", nf.format(h.count)), bar); hb.append(row); } hb.append(el("p", "usage-note", "تقريبي: يُعدّ الإنجاز عند أول إكمال للدرس على الجهاز، وبدون أسماء أو معرّفات.")); } else hb.append(el("p", "admin-empty", "لا توجد بيانات بعد."));
  const pb = el("div", "usage-block"); pb.append(el("h3", "", "المستخدمون (يظهر لحساب الإدارة فقط)"));
  const ppl = data.people && Array.isArray(data.people.items) ? data.people.items : [];
  if (!ppl.length) pb.append(el("p", "admin-empty", "لا توجد بيانات بعد. الأسماء تظهر لمن يسجل دخوله من الآن."));
  else { const tb = el("div", "usage-people"); const head = el("div", "usage-prow usage-phead"); head.append(el("span", "", "الاسم"), el("span", "", "آخر دخول"), el("span", "", "دروس")); tb.append(head);
    for (const p of ppl) { const r = el("div", "usage-prow"); const nm = el("span", "", p.name || "بدون اسم"); if (!p.name) nm.className = "usage-noname"; r.append(nm, el("span", "", lbl(p.last) + "/" + p.last.slice(0, 4)), el("span", "", nf.format(p.lessons))); tb.append(r); }
    pb.append(tb); if (data.people.total > ppl.length) pb.append(el("p", "usage-note", "يظهر آخر " + nf.format(ppl.length) + " من " + nf.format(data.people.total) + "."));
    pb.append(el("p", "usage-note", "الاسم هو اسم الحساب كما كتبه صاحبه، بدون بريد أو رقم. الأسماء تُحفظ عند أول دخول بعد هذا التحديث، ومن دخل قبله يظهر بدون اسم لحد ما يدخل تاني.")); }
  root.append(grid, cw, hb, pb, cols, note);
}
