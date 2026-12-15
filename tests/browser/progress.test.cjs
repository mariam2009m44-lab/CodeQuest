const { test, before, after } = require('node:test');
const { strict: assert } = require('node:assert');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');
const { chromium } = require('playwright');

const root = resolve(__dirname, '../..');
const origin = 'http://codequest.test';
const base = `${origin}/CodeQuest/`;
let browser;

// The deployed HTML and app.js run in Chromium with stubbed authentication
// and Firestore. Unrelated scripts and all other external requests are blocked.
const authFixture = `
export async function requireUser() { return getCurrentUser(); }
export function getCurrentUser() { return { uid: window.fixture.uid }; }
export function ensureUserProfile() {
  return window.fixture.failProfile
    ? Promise.reject(new Error('test: offline profile'))
    : new Promise(() => {});
}
export async function logoutUser() {}
`;
const firestoreFixture = `
export const doc = (_, ...path) => path.join('/');
export const collection = doc;
export const query = path => path;
export const where = () => {};
export function onSnapshot(path, ...args) {
  // Two listeners read /lessonProgress: the app.js statistics one (metadata updates)
  // and profile.html's own badge/count one. Both must receive what the test sends,
  // because profile.html shows the account count and the device count separately.
  if (!path.endsWith('/lessonProgress')) return () => {};
  const ok = args.at(-2), fail = args.at(-1);
  const snapshot = (records, metadata = {}) => ({
    docs: records.map(record => ({ data: () => record })),
    metadata,
    forEach: fn => records.forEach(record => fn({ data: () => record }))
  });
  window.fixture.sinks = window.fixture.sinks || [];
  window.fixture.fails = window.fixture.fails || [];
  window.fixture.sinks.push((records, metadata) => ok(snapshot(records, metadata)));
  window.fixture.fails.push(fail);
  window.fixture.send = (records, metadata = {}) => window.fixture.sinks.forEach(fn => fn(records, metadata));
  window.fixture.fail = () => window.fixture.fails.forEach(fn => fn(new Error('test: unavailable progress')));
  if (!args[0]?.includeMetadataChanges) setTimeout(() => window.fixture.send([], {}), 0);
  return () => {};
}
`;

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function openFixture(t, pageName, viewport, { uid = 'learner-a', failProfile = false, seed = {} } = {}) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.addInitScript(({ uid, failProfile, seed }) => {
    window.fixture = { uid, failProfile };
    for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
    localStorage.setItem('codequest_learner-a_cody_python_completed_lessons', '["1_0", "1_0", "1_104"]');
    localStorage.setItem('codequest_learner-b_cody_python_completed_lessons', '["2_0", "2_1"]');
  }, { uid, failProfile, seed });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice('/CodeQuest/'.length);
    const js = body => route.fulfill({ contentType: 'application/javascript', body });
    if (url.origin === 'https://www.gstatic.com' && url.pathname === '/firebasejs/10.8.1/firebase-firestore.js') {
      return js(firestoreFixture);
    }
    if (url.origin !== origin || !url.pathname.startsWith('/CodeQuest/')) return route.abort();
    if (path === 'js/auth.js') return js(authFixture);
    if (path === 'js/firebase-config.js') return js('export const db = {};');
    const ext = extname(path);
    // app.js now reads lesson progress through the shared account reader, so it is served
    // like app.js itself; every other script stays blocked.
    if (ext === '.js' && !['js/app.js', 'js/account-progress.js', 'js/avatars.js', 'js/theme.js', 'js/wallet.js'].includes(path)) return route.abort();
    const contentType = ({ '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css' })[ext];
    const file = resolve(root, path);
    if (!contentType || !file.startsWith(root + sep)) return route.abort();
    const body = await readFile(file).catch(() => null);
    return body ? route.fulfill({ contentType, body }) : route.fulfill({ status: 404 });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(`${base}${pageName}`, { waitUntil: 'domcontentloaded' });
  return page;
}

async function expectText(page, selector, text) {
  await page.waitForFunction(({ selector, text }) => document.querySelector(selector)?.textContent.trim() === text,
    { selector, text }, { timeout: 4500 });
}

const count = '.js-completed-lessons';
const status = '.js-lesson-progress-status';
const python = (chapter, lesson) => ({ language: 'python', chapter, lesson, completed: true });

test(`dashboard.html: local progress survives a profile failure and reload at 360px`, { timeout: 25000 }, async t => {
  const page = await openFixture(t, 'dashboard.html', { width: 360, height: 800 }, { failProfile: true });
  await expectText(page, count, '1');
  await page.evaluate(() => window.fixture.fail());
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('تعذر تحميل تقدم الحساب'), status);
  await expectText(page, count, '1');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expectText(page, count, '1');
});

// profile.html never adds the account count and the device count into one number:
// the account count is what the server holds, the device count is what only this
// browser has, and each is labelled on the page.
test('profile.html: account lessons and device lessons stay two labelled numbers at 390px', { timeout: 25000 }, async t => {
  const page = await openFixture(t, 'profile.html', { width: 390, height: 800 }, { failProfile: true });
  await expectText(page, '#accountLessons', '0');
  await expectText(page, '#deviceLessons', '1');
  await page.evaluate(() => window.fixture.fail());
  await page.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('تعذر تحميل تقدم الحساب'), status);
  await expectText(page, '#accountLessons', '0');
  await expectText(page, '#deviceLessons', '1');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expectText(page, '#accountLessons', '0');
  await expectText(page, '#deviceLessons', '1');
});

test('desktop dashboard: pending profile does not block progress; cached and remote records count once and exams do not count', { timeout: 25000 }, async t => {
  const page = await openFixture(t, 'dashboard.html', { width: 1366, height: 900 });
  await expectText(page, count, '1');
  await page.evaluate(records => window.fixture.send(records, { fromCache: true }), [python(0, 0), python(0, 104)]);
  await expectText(page, status, 'عرض آخر بيانات متاحة على الجهاز؛ المزامنة غير مؤكدة.');
  await expectText(page, count, '1');
  await page.evaluate(records => window.fixture.send(records, { fromCache: false, hasPendingWrites: true }), [python(0, 0)]);
  await expectText(page, status, 'عرض آخر بيانات متاحة على الجهاز؛ المزامنة غير مؤكدة.');
  await page.evaluate(records => window.fixture.send(records, { fromCache: false }), [python(0, 0), python(0, 1), python(0, 104), python(12, 105)]);
  // The account record is the source this page reads first, and this fixture cannot reach the
  // Worker, so the page says so instead of pretending the number is the account's.
  await expectText(page, status, 'تعذر تحميل تقدم الحساب؛ المعروض من هذا الجهاز.');
  await expectText(page, count, '2');
  assert.equal(new URL(page.url()).pathname, '/CodeQuest/dashboard.html');
});

test('local progress only reads the active learner and ignores a former learner’s delayed event', { timeout: 25000 }, async t => {
  const page = await openFixture(t, 'dashboard.html', { width: 390, height: 800 }, { uid: 'learner-b' });
  await expectText(page, count, '2');
  await page.evaluate(records => {
    window.fixture.uid = 'learner-a';
    window.fixture.send(records, { fromCache: false });
  }, [python(0, 0), python(0, 1), python(0, 2)]);
  await expectText(page, count, '2');
});

test('dashboard counts lessons finished in the studio (map records, all four tracks) for this account only', { timeout: 25000 }, async t => {
  const rec = (c, l) => ({ chapter: c, lesson: l, completed: true, source: 'studio-device-only' });
  const seed = {
    'codequest_lesson_progress_learner-c_python': JSON.stringify([rec(0, 0), rec(0, 1)]),
    'codequest_lesson_progress_learner-c_java': JSON.stringify([rec(0, 0)]),
    'codequest_lesson_progress_anon_python': JSON.stringify([rec(1, 0), rec(1, 1), rec(1, 2)]),
    'codequest_lesson_progress_learner-d_python': JSON.stringify([rec(2, 0)])
  };
  const page = await openFixture(t, 'dashboard.html', { width: 390, height: 800 }, { uid: 'learner-c', seed });
  await expectText(page, count, '3');
  await page.waitForFunction(() => { const e = document.querySelector('.js-python-progress-label'); return e && e.textContent.trim() !== '0%'; });
});
