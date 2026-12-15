// Owner overview: the one screen that answers "what is happening on my platform right now"
// without a filter or a search box. Pure shaping only; the Worker does the reading.
export const ACTIVE_MINUTES = 15;
export const STALE_DAYS = 14;
export const FEED_LIMIT = 6;
export const LIST_LIMIT = 5;

const nameOf = row => String((row && (row.displayName || row.email)) || "مستخدم");
const ms = v => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v === "string") { const t = Date.parse(v); return Number.isFinite(t) ? t : (Number(v) || 0); }
  return 0;
};
const newest = (list, key = "at") => list.sort((a, b) => ms(b[key]) - ms(a[key]));

function kindOf(kind) {
  return String(kind || "");
}

export function buildOverview(input) {
  const now = ms(input && input.now);
  const todayStart = ms(input && input.todayStart);
  const students = Array.isArray(input && input.students) ? input.students : [];
  const summaries = (input && input.summaries) || {};
  const feeds = Array.isArray(input && input.feeds) ? input.feeds : [];
  const feedback = Array.isArray(input && input.feedback) ? input.feedback : [];
  const pending = (input && input.pending) || {};
  const lastNotice = (input && input.lastNotice) || null;
  const seenAt = ms(input && input.seenAt);
  const activeMs = ACTIVE_MINUTES * 60000;
  const staleMs = STALE_DAYS * 86400000;

  const people = students.map(s => {
    const sum = summaries[s.uid] || {};
    return {
      uid: String(s.uid || ""),
      name: nameOf(s),
      joinedAt: ms(s.createdAt),
      lastAt: ms(sum.lastAt),
      lastSigninAt: ms(sum.lastSigninAt),
      lastKind: kindOf(sum.lastKind),
      lastPage: String(sum.lastPage || ""),
      lessonsDone: ms(sum.lessonsDone),
      examsPassed: ms(sum.examsPassed)
    };
  });

  const activeNow = newest(people.filter(p => p.lastAt && now - p.lastAt <= activeMs), "lastAt")
    .map(p => ({ uid: p.uid, name: p.name, at: p.lastAt, kind: p.lastKind, page: p.lastPage }));
  const signinsToday = newest(people.filter(p => p.lastSigninAt >= todayStart && todayStart > 0), "lastSigninAt")
    .map(p => ({ uid: p.uid, name: p.name, at: p.lastSigninAt }));
  const workedToday = people.filter(p => p.lastAt >= todayStart && todayStart > 0).length;
  const newestLearners = newest(people.filter(p => p.joinedAt), "joinedAt")
    .slice(0, LIST_LIMIT)
    .map(p => ({ uid: p.uid, name: p.name, at: p.joinedAt }));
  const stale = people
    .filter(p => !p.lastAt || now - p.lastAt > staleMs)
    .sort((a, b) => a.lastAt - b.lastAt)
    .map(p => ({ uid: p.uid, name: p.name, at: p.lastAt }));

  // Newest lessons and quiz passes across the learners whose recent record was read.
  const lessons = [];
  const passes = [];
  for (const f of feeds) {
    const who = people.find(p => p.uid === f.uid);
    const label = who ? who.name : "مستخدم";
    for (const l of (Array.isArray(f.lessons) ? f.lessons : [])) {
      if (ms(l.at)) lessons.push({ uid: String(f.uid || ""), name: label, id: String(l.id || ""), language: String(l.language || ""), at: ms(l.at) });
    }
    for (const e of (Array.isArray(f.exams) ? f.exams : [])) {
      if (e.passed === true && ms(e.at)) passes.push({ uid: String(f.uid || ""), name: label, key: String(e.key || ""), percent: ms(e.percent), at: ms(e.at) });
    }
  }
  const newestLessons = newest(lessons).slice(0, FEED_LIMIT);
  const newestQuizPasses = newest(passes).slice(0, FEED_LIMIT);

  // Feedback: newest first, and "new" means newer than the moment the owner last opened the reader.
  const notes = feedback
    .filter(f => ms(f.createdAt))
    .sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  const newNotes = seenAt ? notes.filter(f => ms(f.createdAt) > seenAt) : notes;
  const feedbackOut = {
    newCount: newNotes.length,
    seenAt: seenAt || 0,
    items: notes.slice(0, LIST_LIMIT).map(f => ({
      id: String(f.id || ""),
      kind: String(f.kind || ""),
      rating: ms(f.rating),
      message: String(f.message || "").slice(0, 240),
      name: String(f.name || ""),
      page: String(f.page || ""),
      createdAt: ms(f.createdAt),
      isNew: seenAt ? ms(f.createdAt) > seenAt : true
    }))
  };

  const trainers = Array.isArray(pending.trainers) ? pending.trainers : [];
  const guardians = Array.isArray(pending.guardians) ? pending.guardians : [];
  const reports = Array.isArray(pending.reports) ? pending.reports : [];
  const waiting = trainers.length + guardians.length + reports.length;

  // What needs a look: a mail path that failed, a form the site refused, learners who went quiet.
  const alerts = [];
  if (lastNotice && lastNotice.reason && lastNotice.reason !== "sent") {
    const reason = String(lastNotice.reason);
    const text = reason.startsWith("http_") ? "مزوّد البريد رفض آخر إشعار (" + reason.slice(5) + ")"
      : reason.startsWith("missing_") ? "إعداد الإشعار ناقص في Cloudflare"
        : reason === "cap" ? "وصل إشعار البريد للحد اليومي"
          : reason === "off" ? "إشعار البريد متوقف"
            : "آخر إشعار بريد لم يُرسل";
    alerts.push({ kind: "mail", text, at: String(lastNotice.at || ""), tab: "usage" });
  }
  if (ms(input && input.rejectedToday) > 0) {
    alerts.push({ kind: "form", text: "نموذج «قل لنا ما رأيك» رفض " + ms(input.rejectedToday) + " إرسالًا النهاردة", at: "", tab: "usage" });
  }
  if (stale.length) {
    alerts.push({ kind: "stale", text: stale.length + " حساب من غير أي نشاط من " + STALE_DAYS + " يوم", at: "", tab: "users" });
  }

  return {
    success: true,
    now,
    todayStart,
    keptDays: ms(input && input.keptDays) || 30,
    counts: {
      activeNow: activeNow.length,
      signinsToday: signinsToday.length,
      workedToday,
      students: people.length,
      newFeedback: feedbackOut.newCount,
      waiting
    },
    activeNow: activeNow.slice(0, LIST_LIMIT),
    signinsToday: signinsToday.slice(0, LIST_LIMIT),
    newestLearners,
    newestLessons,
    newestQuizPasses,
    feedback: feedbackOut,
    pending: {
      trainers: trainers.slice(0, LIST_LIMIT),
      guardians: guardians.slice(0, LIST_LIMIT),
      reports: reports.slice(0, LIST_LIMIT),
      total: waiting
    },
    stale: stale.slice(0, LIST_LIMIT),
    staleTotal: stale.length,
    alerts
  };
}
