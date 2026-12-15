// The owner's overview: what is happening on the platform right now, with nothing typed.
// Every card is newest first, every card says so when it is empty, and every card opens the
// fuller view it summarises. Rendering only: the Worker sends the numbers.
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
};

const AR = {
  now: "دلوقتي",
  minute: "دقيقة",
  hour: "ساعة",
  day: "يوم",
  week: "أسبوع",
  month: "شهر"
};

// "من ٣ دقايق" reads better than a timestamp when the question is "what is happening now".
export function ago(ms, now) {
  const t = Number(ms) || 0;
  if (!t) return "لسه مبدأش";
  const diff = Math.max(0, (Number(now) || Date.now()) - t);
  const min = Math.floor(diff / 60000);
  if (min < 1) return AR.now;
  if (min < 60) return "من " + min + " " + AR.minute;
  const hr = Math.floor(min / 60);
  if (hr < 24) return "من " + hr + " " + AR.hour;
  const dy = Math.floor(hr / 24);
  if (dy < 7) return "من " + dy + " " + AR.day;
  if (dy < 35) return "من " + Math.floor(dy / 7) + " " + AR.week;
  return "من " + Math.floor(dy / 30) + " " + AR.month;
}

export function day(ms) {
  const t = Number(ms) || 0;
  if (!t) return "غير مسجل";
  try { return new Date(t).toLocaleDateString("ar-EG", { dateStyle: "medium" }); } catch { return new Date(t).toISOString().slice(0, 10); }
}

const KIND_AR = {
  signin: "دخول", signout: "خروج", page: "فتح صفحة", lesson_start: "بدأ درسًا", lesson_done: "أنهى درسًا",
  game: "لعب لعبة", project: "مشروع", quiz: "اختبار درس", exam: "اختبار وحدة", certificate: "شهادة"
};
import { sparkline } from "./admin-charts.js";
const TRACK_AR = { python: "بايثون", javascript: "جافاسكربت", cpp: "سي بلس بلس", java: "جافا" };
const FB_KIND = { problem: "مشكلة", suggestion: "اقتراح", other: "أخرى" };

function card({ title, badge, linkText, onLink, rows, empty, tone }) {
  const box = el("section", "ov-card" + (tone ? " ov-" + tone : ""));
  const head = el("div", "ov-head");
  const left = el("div", "ov-title");
  left.append(el("h3", "", title));
  if (badge !== undefined && badge !== null && badge !== "" && badge !== 0) left.append(el("span", "ov-badge", badge));
  head.append(left);
  if (onLink) {
    const b = el("button", "ov-link", linkText || "شوف الكل");
    b.type = "button";
    b.addEventListener("click", onLink);
    head.append(b);
  }
  box.append(head);
  if (!rows || !rows.length) {
    box.append(el("p", "ov-empty", empty || "مفيش حاجة هنا دلوقتي."));
    return box;
  }
  const list = el("div", "ov-rows");
  for (const r of rows) list.append(r);
  box.append(list);
  return box;
}

function row(name, detail, time, extra) {
  const r = el("div", "ov-row");
  const main = el("div", "ov-row-main");
  const line = el("p", "ov-row-name", name);
  if (extra) line.append(extra);
  main.append(line);
  if (detail) main.append(el("p", "ov-row-detail", detail));
  r.append(main);
  if (time) r.append(el("span", "ov-row-time", time));
  return r;
}

export function renderOverview(target, data, opts) {
  if (!target) return;
  const options = opts || {};
  const now = Number(data && data.now) || Date.now();
  const go = options.goTab || (() => {});
  target.replaceChildren();
  if (!data || data.success === false) {
    target.append(el("p", "admin-empty", "تعذّر تحميل ملخص اللوحة الآن."));
    return;
  }

  const counts = data.counts || {};
  const strip = el("div", "ov-strip");
  const facts = [
    ["نشطين الآن", counts.activeNow],
    ["دخلوا النهاردة", counts.signinsToday],
    ["اشتغلوا النهاردة", counts.workedToday],
    ["ملاحظات جديدة", counts.newFeedback],
    ["مستنيين قرارك", counts.waiting]
  ];
  for (const [label, value] of facts) {
    const cell = el("div", "ov-fact");
    cell.append(el("strong", "", String(value ?? 0)), el("span", "", label));
    strip.append(cell);
  }
  target.append(strip);

  const grid = el("div", "ov-grid");

  const alerts = Array.isArray(data.alerts) ? data.alerts : [];
  grid.append(card({
    title: "محتاج انتباهك",
    badge: alerts.length,
    tone: alerts.length ? "warn" : "",
    rows: alerts.map(a => {
      const b = el("button", "ov-row-link", String(a.text || ""));
      b.type = "button";
      b.addEventListener("click", () => go(String(a.tab || "usage")));
      return b;
    }),
    empty: "مفيش حاجة محتاجة انتباهك دلوقتي، وكل الإشعارات وصلت."
  }));

  const pending = data.pending || {};
  const waitingRows = [];
  for (const t of (pending.trainers || [])) waitingRows.push(row(t.name || "طلب مدرب", "طلب انضمام كمدرب", t.at ? ago(Date.parse(t.at) || 0, now) : ""));
  for (const g of (pending.guardians || [])) waitingRows.push(row(g.name || "طالب", "موافقة ولي أمر", g.at ? ago(Date.parse(g.at) || 0, now) : ""));
  for (const r of (pending.reports || [])) waitingRows.push(row(r.name || "بلاغ", "بلاغ في مجموعة", r.at ? ago(Date.parse(r.at) || 0, now) : ""));
  grid.append(card({
    title: "مستني قرارك",
    tone: "wait",
    badge: pending.total || waitingRows.length,
    linkText: "افتح الطلبات",
    onLink: () => go("instructors"),
    rows: waitingRows,
    empty: "مفيش طلبات مستنية قرارك."
  }));

  const feedback = data.feedback || {};
  grid.append(card({
    title: "ملاحظات الزوار",
    tone: "note",
    badge: feedback.newCount || 0,
    linkText: "افتح الملاحظات",
    onLink: () => {
      if (typeof options.onSeenFeedback === "function") options.onSeenFeedback();
      go("usage");
      const box = document.getElementById("adminFeedback");
      if (box) box.scrollIntoView({ block: "start" });
    },
    rows: (feedback.items || []).map(f => {
      const tag = f.isNew ? el("span", "ov-new", "جديد") : null;
      return row((FB_KIND[f.kind] || "ملاحظة") + " · " + f.rating + "/10", String(f.message || "").slice(0, 90), ago(f.createdAt, now), tag);
    }),
    empty: "مفيش ملاحظات جديدة."
  }));

  grid.append(card({
    title: "نشطين الآن",
    tone: "live",
    badge: (data.activeNow || []).length,
    linkText: "كل من دخل",
    onLink: () => go("users"),
    rows: (data.activeNow || []).map(p => row(p.name, KIND_AR[p.kind] || "نشاط" + (p.page ? " · " + p.page : ""), ago(p.at, now))),
    empty: "مفيش حد شغّال على المنصة في آخر ربع ساعة."
  }));

  grid.append(card({
    title: "دخلوا النهاردة",
    tone: "people",
    badge: (data.signinsToday || []).length,
    linkText: "كل من دخل",
    onLink: () => go("users"),
    rows: (data.signinsToday || []).map(p => row(p.name, "سجّل الدخول", ago(p.at, now))),
    empty: "مفيش حد سجّل دخول النهاردة لسه."
  }));

  grid.append(card({
    title: "أحدث دروس خلصت",
    tone: "learn",
    badge: (data.newestLessons || []).length,
    linkText: "كل من دخل",
    onLink: () => go("users"),
    rows: (data.newestLessons || []).map(l => row(l.name, (TRACK_AR[l.language] || l.language || "درس") + " · " + l.id, ago(l.at, now))),
    empty: "مفيش دروس خلصت في آخر ٣٠ يوم."
  }));

  grid.append(card({
    title: "أحدث اختبارات ناجحة",
    tone: "pass",
    badge: (data.newestQuizPasses || []).length,
    linkText: "كل من دخل",
    onLink: () => go("users"),
    rows: (data.newestQuizPasses || []).map(e => row(e.name, e.key + " · " + e.percent + "%", ago(e.at, now))),
    empty: "مفيش اختبارات ناجحة في آخر ٣٠ يوم."
  }));

  grid.append(card({
    title: "أحدث متعلمين",
    tone: "fresh",
    badge: (data.newestLearners || []).length,
    linkText: "الطلاب",
    onLink: () => go("students"),
    rows: (data.newestLearners || []).map(p => row(p.name, "انضم للمنصة", ago(p.at, now))),
    empty: "مفيش حسابات متعلمين لسه."
  }));

  // Two weeks of daily active accounts, with this week against the one before it.
  const trend = data.trend || null;
  if (trend && Array.isArray(trend.days) && trend.days.length) {
    const box = el("section", "ov-card ov-trend");
    const head = el("div", "ov-head");
    const left = el("div", "ov-title");
    left.append(el("h3", "", "اتجاه آخر أسبوعين"));
    head.append(left);
    box.append(head);
    box.append(sparkline(trend.days, { label: "الحسابات النشطة يومًا بيوم" }));
    const line = el("p", "ov-trend-line");
    const arrow = trend.delta > 0 ? "▲" : trend.delta < 0 ? "▼" : "=";
    const tone = trend.delta > 0 ? "up" : trend.delta < 0 ? "down" : "flat";
    line.append(el("strong", "ov-trend-num " + tone, (trend.thisWeek || 0) + " حساب نشط الأسبوع ده"));
    if (trend.hasLast) line.append(el("span", "ov-trend-delta " + tone, arrow + " " + Math.abs(trend.delta || 0) + "% عن الأسبوع اللي فات (" + (trend.lastWeek || 0) + ")"));
    else line.append(el("span", "ov-trend-delta", "مفيش أسبوع سابق محفوظ للمقارنة"));
    box.append(line);
    grid.append(box);
  }

  const stale = Array.isArray(data.stale) ? data.stale : [];
  grid.append(card({
    title: "من غير نشاط من أسبوعين",
    tone: "quiet",
    badge: data.staleTotal || stale.length,
    linkText: "كل من دخل",
    onLink: () => go("users"),
    rows: stale.map(p => row(p.name, "آخر نشاط", p.at ? ago(p.at, now) : "لسه مبدأش")),
    empty: "كل الحسابات فيها نشاط قريب."
  }));

  target.append(grid);
  const foot = el("p", "ov-foot", "الأرقام من سجل آخر " + (data.keptDays || 30) + " يوم. كل حاجة هنا الأحدث الأول، ومحتاجة ضغطة واحدة توصلها.");
  target.append(foot);
}
