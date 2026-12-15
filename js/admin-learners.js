// The learners directory and one learner's whole record.
// Everything here comes from what the Worker actually keeps, and anything the site never recorded
// says so in words ("غير مسجل") instead of a blank or a zero that reads like a failure.
const TRACK_AR = { python: "بايثون", javascript: "جافاسكربت", cpp: "سي بلس بلس", java: "جافا" };
const KIND_AR = { signin: "دخول", signout: "خروج", page: "فتح صفحة", lesson_start: "بدأ درسًا", lesson_done: "أنهى درسًا", game: "لعب لعبة", project: "مشروع", quiz: "اختبار درس", exam: "اختبار وحدة", certificate: "شهادة" };
const KIND_ICON = { signin: "🔑", signout: "🚪", page: "📄", lesson_start: "▶️", lesson_done: "✅", game: "🎮", project: "🛠️", quiz: "📝", exam: "🎓", certificate: "🏅" };
export const NOT_RECORDED = "غير مسجل";

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = String(text);
  return n;
}
function num(v) { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; }

// A date the site actually wrote. Zero means it was never recorded, and that is what we print.
export function when(ms) {
  const n = num(ms);
  if (!n) return NOT_RECORDED;
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return NOT_RECORDED;
  // Day, month name, year: numeric-only dates get reordered by the bidi algorithm in RTL text, and a
  // month name keeps every date reading the same way it was written.
  return d.toLocaleString("ar-EG", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\s/g, "\u00A0");
}
export function dayOnly(ms) {
  const n = num(ms);
  if (!n) return NOT_RECORDED;
  const d = new Date(n);
  if (Number.isNaN(d.getTime())) return NOT_RECORDED;
  return d.toLocaleDateString("ar-EG", { day: "numeric", month: "long", year: "numeric" }).replace(/\s/g, "\u00A0");
}
// Arabic counts change shape with the number: one, two, a few (3-10), and the rest.
function counted(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return few.replace("%n", String(n));
  return many.replace("%n", String(n));
}
// One preposition for every span ("قبل ..."), so the badge and the line under it always read the same way.
export function ago(ms, now) {
  const n = num(ms);
  if (!n) return NOT_RECORDED;
  const min = Math.round(Math.max(0, now - n) / 60000);
  if (min < 1) return "قبل لحظات";
  if (min < 60) return counted(min, "قبل دقيقة", "قبل دقيقتين", "قبل %n دقائق", "قبل %n دقيقة");
  const hr = Math.round(min / 60);
  if (hr < 24) return counted(hr, "قبل ساعة", "قبل ساعتين", "قبل %n ساعات", "قبل %n ساعة");
  const day = Math.round(hr / 24);
  if (day < 30) return counted(day, "قبل يوم", "قبل يومين", "قبل %n أيام", "قبل %n يوم");
  const mo = Math.round(day / 30);
  if (mo < 12) return counted(mo, "قبل شهر", "قبل شهرين", "قبل %n شهور", "قبل %n شهر");
  return counted(Math.round(mo / 12), "قبل سنة", "قبل سنتين", "قبل %n سنين", "قبل %n سنة");
}
function track(lang) { return TRACK_AR[lang] || String(lang || ""); }
function line(text) { const p = el("p", "", text); p.style.textAlign = "start"; p.style.margin = "4px 0"; return p; }
function parts(list) {
  const p = line("");
  for (const [text, noWrap] of list) {
    const s = el("span", "", text);
    if (noWrap) s.style.whiteSpace = "nowrap";
    p.append(s);
  }
  return p;
}
function chip(text, tone) {
  const s = el("span", "admin-status" + (tone ? " is-" + tone : ""), text);
  return s;
}
// Lesson and unit names come from the site's own curriculum index; the id is never shown as text.
function lessonName(id, titles) {
  const t = titles && titles.lessons ? titles.lessons[String(id || "")] : "";
  return t || "";
}
function unitLabel(key, titles) {
  const raw = String(key || "");
  const named = titles && titles.units ? titles.units[raw] : "";
  const m = raw.match(/^([a-z+]+)-(\d+)$/i);
  const lang = m ? track(m[1].toLowerCase()) : "";
  if (named) return lang ? lang + " · " + named : named;
  if (m) return lang + " · وحدة " + m[2];
  return raw;
}

// ---- the directory: every account that exists, newest activity first, no typing needed ----
export function renderLearnerList(target, items, opts) {
  if (!target) return;
  const options = opts || {};
  const now = Date.now();
  target.replaceChildren();
  const rows = Array.isArray(items) ? items.slice() : [];
  if (!rows.length) { target.append(el("p", "admin-empty", "مفيش حسابات مسجلة لسه.")); return; }
  rows.sort((a, b) => {
    const as = a && a.summary ? 1 : 0, bs = b && b.summary ? 1 : 0;
    if (as !== bs) return bs - as;
    if (as && bs) return (num(b.lastAt) - num(a.lastAt)) || (num(b.joinedAt) - num(a.joinedAt));
    return num(b.joinedAt) - num(a.joinedAt);
  });
  for (const u of rows) {
    const card = el("article", "admin-student");
    card.dataset.uid = String(u.uid || "");
    const head = el("div", "admin-application-head");
    head.append(el("h3", "", u.displayName || u.email || "حساب بدون اسم"));
    if (u.summary) head.append(chip(u.lastAt ? "آخر نشاط " + ago(u.lastAt, now) : "مفيش نشاط مسجل", u.lastAt ? "" : "quiet"));
    else head.append(chip("بياناته بتتجيب…", "quiet"));
    const details = el("div", "admin-details");
    details.append(line("البريد: " + (u.email || NOT_RECORDED)));
    details.append(parts([["انضم: ", false], [dayOnly(u.joinedAt), true]]));
    if (u.summary) {
      details.append(parts([["آخر دخول: ", false], [when(u.lastSigninAt), true]]));
      if (u.lastKind) details.append(line("آخر خطوة: " + (KIND_AR[u.lastKind] || u.lastKind) + (u.lastPage ? " · " + u.lastPage : "")));
      const facts = el("p", "");
      [["دروس " + (num(u.lessonsDone) || 0)], ["وحدات ناجحة " + (num(u.examsPassed) || 0)], ["أحداث " + (num(u.events) || 0)]].forEach(([text], i) => {
        const s = el("span", "", (i ? " · " : "") + text);
        s.style.whiteSpace = "nowrap";
        facts.append(s);
      });
      details.append(facts);
      if (u.wallet) {
        const w = el("p", "");
        [["المستوى " + (num(u.wallet.level) || 1)], [(num(u.wallet.xp) || 0) + " نقطة"], [(num(u.wallet.stars) || 0) + " جوهرة"]].forEach(([text], i) => {
          const s = el("span", "", (i ? " · " : "") + text);
          s.style.whiteSpace = "nowrap";
          w.append(s);
        });
        details.append(w);
      }
    } else {
      details.append(line("آخر دخول: " + NOT_RECORDED));
    }
    const actions = el("div", "admin-actions");
    const open = el("button", "admin-refresh", "كل سجله");
    open.type = "button";
    open.addEventListener("click", () => { if (typeof options.onOpen === "function") options.onOpen(u.uid, open); });
    actions.append(open);
    card.append(head, details, actions);
    target.append(card);
  }
}

// ---- one learner: everything recorded, in sections, newest first ----
export function renderLearnerRecord(target, data, opts) {
  if (!target) return;
  const options = opts || {};
  const now = Date.now();
  const d = data || {};
  const p = d.profile || {};
  const wallet = d.wallet || null;
  const retention = num(d.retentionDays) || 90;
  target.replaceChildren();
  target.hidden = false;

  const section = (heading, note) => {
    const box = el("article", "admin-application");
    box.append(el("h3", "", heading));
    if (note) box.append(el("p", "admin-note", note));
    const wrap = el("div", "admin-details admin-facts");
    box.append(wrap);
    target.append(box);
    return wrap;
  };

  // Identity and totals: the facts that are always kept, whatever the activity window says.
  const top = el("article", "admin-application");
  const title = el("div", "admin-application-head");
  title.append(el("h3", "", p.displayName || p.email || "حساب بدون اسم"));
  top.append(title);
  const card = el("div", "admin-details admin-facts");
  card.append(line("البريد: " + (p.email || NOT_RECORDED)));
  card.append(parts([["انضم: ", false], [when(p.createdAt || p.joinedAt), true]]));
  card.append(parts([["آخر نشاط: ", false], [when(d.lastAt), true], [num(d.lastAt) ? " · " + ago(d.lastAt, now) : "", true]]));
  card.append(line("آخر خطوة: " + (d.lastKind ? (KIND_AR[d.lastKind] || d.lastKind) + (d.lastPage ? " · " + d.lastPage : "") : NOT_RECORDED)));
  card.append(parts([["آخر دخول: ", false], [when(d.lastSigninAt), true]]));
  if (wallet) {
    card.append(parts([["المستوى: ", false], [String(num(wallet.level) || 1), true], [" · النقاط: ", false], [String(num(wallet.xp) || 0), true], [" · الجواهر: ", false], [String(num(wallet.stars) || 0), true]]));
  } else {
    card.append(line("المستوى والنقاط والجواهر: " + NOT_RECORDED));
  }
  const tracks = Object.keys(d.byLanguage || {}).filter(k => num(d.byLanguage[k]) > 0).map(track);
  card.append(line("المسارات: " + (tracks.length ? tracks.join("، ") : NOT_RECORDED)));
  card.append(line("دروس مكتملة: " + (num(d.lessonsDone) || 0) + " · وحدات ناجحة: " + (num(d.examsPassed) || 0)));
  top.append(card);
  target.append(top);

  // Lessons completed, each with the date the server stamped.
  const titles = options.titles || null;
  const lessons = Array.isArray(d.lessons) ? d.lessons.slice() : [];
  const lessonsWrap = section("الدروس المكتملة", lessons.length ? "مرتبة بالأحدث. التاريخ بيتسجل من ٩ ديسمبر ٢٠٢٦، وأي درس قبله بيظهر «غير مسجل»." : "");
  if (!lessons.length) lessonsWrap.append(el("p", "admin-empty", "مفيش دروس مكتملة مسجلة على الحساب."));
  for (const l of lessons) {
    const name = lessonName(l.id, titles);
    lessonsWrap.append(parts([[name ? track(l.language) + " · " + name : track(l.language) + " · درس في وحدة " + (String(l.id || "").match(/-(\d+)-/) || [])[1], false], [" — ", false], [when(l.at), true]]));
  }

  // Unit exams: best result, pass or fail, and a date only when one was stored.
  const exams = Array.isArray(d.exams) ? d.exams.slice() : [];
  const examsWrap = section("اختبارات الوحدات", exams.length ? "أفضل نتيجة محفوظة لكل وحدة. تاريخ النجاح بيتسجل من ١٥ ديسمبر ٢٠٢٦." : "");
  if (!exams.length) examsWrap.append(el("p", "admin-empty", "مفيش اختبارات وحدات مسجلة."));
  for (const e of exams) {
    examsWrap.append(parts([[unitLabel(e.key, titles), false], [" — ", false], [(num(e.percent) || 0) + "% — ", false], [e.passed ? "ناجح" : "لم ينجح", false], [" — ", false], [when(e.at), true]]));
  }

  // Final exam per track: a percentage and a pass flag, and no date was ever stored.
  const finals = Array.isArray(d.finals) ? d.finals.slice() : [];
  const finalsWrap = section("الاختبار النهائي لكل مسار", finals.length ? "التاريخ مش مسجل للاختبارات النهائية." : "");
  if (!finals.length) finalsWrap.append(el("p", "admin-empty", "مفيش اختبار نهائي مسجل."));
  for (const f of finals) finalsWrap.append(parts([[track(f.language), false], [" — ", false], [(num(f.percent) || 0) + "% — ", false], [f.passed ? "ناجح" : "لم ينجح", false], [" — ", false], [NOT_RECORDED, true]]));

  // Per-lesson tests: best result only, never a date.
  const tests = Array.isArray(d.lessonTests) ? d.lessonTests.slice() : [];
  const testsWrap = section("اختبارات الدروس", tests.length ? "أفضل نتيجة لكل درس. الموقع مابيسجلش تاريخ لاختبارات الدروس." : "");
  if (!tests.length) testsWrap.append(el("p", "admin-empty", "مفيش اختبارات دروس مسجلة."));
  for (const t of tests) testsWrap.append(parts([[lessonName(t.id, titles) ? track(String(t.id).split("-")[0]) + " · " + lessonName(t.id, titles) : String(t.id || ""), false], [" — ", false], [(num(t.percent) || 0) + "% — ", false], [t.passed ? "ناجح" : "لم ينجح", false], [" — ", false], [NOT_RECORDED, true]]));

  // Certificates keep their issue date.
  const certs = Array.isArray(d.certs) ? d.certs.slice() : [];
  const certsWrap = section("الشهادات", "");
  if (!certs.length) certsWrap.append(el("p", "admin-empty", "مفيش شهادات صادرة للحساب."));
  for (const c of certs) {
    const issued = Date.parse(String(c.issuedAt || ""));
    certsWrap.append(parts([[track(c.track), false], [" — صدرت ", false], [when(issued), true]]));
  }

  // Every event the store still holds, newest first.
  const events = Array.isArray(d.recent) ? d.recent.slice() : [];
  const eventsWrap = section("سجل الأحداث", "الأحداث الخام بتتحفظ " + retention + " يوم. الأقدم من كده بيتشال، والملخصات فوق بتفضل.");
  if (!events.length) eventsWrap.append(el("p", "admin-empty", "مفيش أحداث محفوظة في آخر " + retention + " يوم."));
  // The log reads as days, not as a wall of timestamps: one heading per day, then the times inside it.
  let shownDay = "";
  for (const ev of events) {
    const at = num(ev.t);
    const dayKey = at ? new Date(at).toLocaleDateString("ar-EG", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).replace(/\s/g, "\u00A0") : NOT_RECORDED;
    if (dayKey !== shownDay) {
      shownDay = dayKey;
      eventsWrap.append(el("p", "ov-day", dayKey));
    }
    const time = at ? new Date(at).toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" }).replace(/\s/g, "\u00A0") : NOT_RECORDED;
    const line2 = el("div", "ov-ev");
    line2.dataset.kind = String(ev.kind || "");
    line2.append(el("span", "ov-ev-dot", ""), el("span", "ov-ev-name", (KIND_AR[ev.kind] || ev.kind || "نشاط") + (ev.page ? " · " + ev.page : "")), el("span", "ov-ev-time", time));
    eventsWrap.append(line2);
  }
  if (typeof options.onRendered === "function") options.onRendered();
  target.style.scrollMarginTop = "84px";
  target.scrollIntoView({ block: "start" });
}
