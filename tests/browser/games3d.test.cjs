const { test, before, after } = require('node:test');
const { strict: assert } = require('node:assert');
const { readFile } = require('node:fs/promises');
const { resolve, extname } = require('node:path');
const { chromium } = require('playwright');

const root = resolve(__dirname, '../..');
const origin = 'http://codequest.test';
const games = ['game-memory', 'game-quiz', 'game-bug', 'game-build', 'game-speed', 'game-match', 'game-image-puzzle'];
let browser;
before(async () => { browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); });
after(async () => { await browser?.close(); });

async function newPage(t) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  t.after(() => context.close());
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/js/auth.js') return route.fulfill({ contentType: 'text/javascript', body: 'export async function requireUser(){return {uid:"test"}}' });
    if (['/js/route-guard.js', '/js/reminders.js', '/js/game-audio.js'].includes(url.pathname)) return route.fulfill({ contentType: 'application/javascript', body: '' });
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json' };
    try { await route.fulfill({ contentType: types[extname(url.pathname)] || 'application/octet-stream', body: await readFile(resolve(root, url.pathname.slice(1))) }); }
    catch { await route.fulfill({ status: 404, body: 'nf' }); }
  });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  return { page, errors };
}

for (const g of games) {
  test(`${g}: loads with the 3D backdrop, no JS errors, no horizontal overflow`, { timeout: 60000 }, async t => {
    const { page, errors } = await newPage(t);
    await page.goto(`${origin}/${g}.html`);
    await page.waitForFunction(() => window.__cq3d && window.__cq3d.ready, null, { timeout: 15000 });
    assert.equal(await page.locator('canvas#bg3d').count(), 1);
    const bg = await page.evaluate(() => ({ body: getComputedStyle(document.body).backgroundImage, html: getComputedStyle(document.documentElement).backgroundImage, theme: document.body.dataset.cqTheme }));
    assert.equal(bg.body, 'none', 'body must not paint over the 3D layer');
    if (bg.theme === 'bright') assert.ok(!/url\(/.test(bg.html) && /gradient/.test(bg.html), 'bright pages use the calm gradient, not the photo');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    assert.deepEqual(errors, []);
  });
}

test('memory game: stars are earned, saved, and unlock the next level', { timeout: 60000 }, async t => {
  const { page, errors } = await newPage(t);
  await page.goto(`${origin}/game-memory.html`);
  assert.equal(await page.locator('.lvl-btn[data-pairs="10"]').isDisabled(), true);
  assert.equal(await page.locator('.lvl-btn[data-pairs="15"]').isDisabled(), true);
  await page.click('.lvl-btn[data-pairs="6"]');
  // Solve with perfect play: flip each term then its definition by reading the hidden labels.
  const pairs = await page.evaluate(() => allPairs.slice(0, 6).map(p => [p.term, p.def]));
  for (const [a, b] of pairs) {
    for (const label of [a, b]) {
      const idx = await page.evaluate(l => [...document.querySelectorAll('.card')].findIndex(c => !c.classList.contains('matched') && !c.classList.contains('flipped') && c.querySelector('.card-back').textContent === l), label);
      await page.locator('.card').nth(idx).click();
    }
    await page.waitForTimeout(60);
  }
  await page.waitForSelector('#winScreen', { state: 'visible', timeout: 5000 });
  assert.match(await page.textContent('#resultTitle'), /★★★/);
  assert.equal(await page.evaluate(() => localStorage.getItem('codequest-memory-stars-6')), '3');
  await page.click('text=المستويات');
  assert.equal(await page.locator('.lvl-btn[data-pairs="10"]').isDisabled(), false);
  assert.equal(await page.locator('.lvl-btn[data-pairs="15"]').isDisabled(), true);
  await page.reload();
  assert.equal(await page.locator('.lvl-btn[data-pairs="10"]').isDisabled(), false, 'unlock persists');
  assert.deepEqual(errors, []);
});

for (const g of ['bug', 'build', 'quiz', 'speed']) {
  test(`game-${g}: level badges, locked levels, stars saved after a win`, { timeout: 90000 }, async t => {
    const { page, errors } = await newPage(t);
    await page.goto(`${origin}/game-${g}.html`);
    assert.equal(await page.locator('.lvl-btn[data-cq-level="easy"] img.cq-badge').count(), 1);
    assert.equal(await page.locator('.lvl-btn[data-cq-level="medium"]').isDisabled(), true);
    assert.equal(await page.locator('.lvl-btn[data-cq-level="hard"]').isDisabled(), true);
    await page.click('.lvl-btn[data-cq-level="easy"]');
    if (g === 'bug') {
      await page.evaluate(() => document.querySelectorAll('#codeContainer .line')[levels[currentLevel].bugIndex].click());
    } else if (g === 'build') {
      // a build level is two rounds: solve the first, open the next, solve that one too
      for (let roundNo = 0; roundNo < 2; roundNo++) {
        const seq = await page.evaluate(() => correctSeq);
        for (const code of seq) {
          await page.evaluate(c => { const b = [...document.querySelectorAll('.code-block')].find(x => x.textContent === c && !x.classList.contains('selected') && x.parentElement === source); b.click(); }, code);
        }
        await page.evaluate(() => check());
        if (roundNo === 0) { await page.waitForSelector('#btnNextRound:not([hidden])'); await page.click('#btnNextRound'); await page.waitForSelector('#sourceZone .code-block'); }
      }
    } else {
      // Answer every question correctly, skipping the animation delays by calling the game's own handlers.
      const n = await page.evaluate(() => currentQs.length);
      for (let i = 0; i < n; i++) {
        if (g === 'quiz') {
          await page.evaluate(() => { const q = currentQs[curr]; document.querySelectorAll('.opt-btn')[optionOrder.indexOf(q.a)].click(); });
          await page.waitForFunction(k => curr > k || document.getElementById('resultScreen').classList.contains('active'), i, { timeout: 5000 });
        } else {
          await page.evaluate(() => ans(currentQs[curr].a));
          await page.click("#continueAnswer");
          await page.waitForFunction(k => curr > k || gameEnded, i, { timeout: 3000 });
        }
      }
    }
    await page.waitForSelector('#resultScreen.active', { timeout: 8000 });
    await page.waitForSelector('.cq-result-stars');
    assert.equal(await page.evaluate(g2 => localStorage.getItem(`codequest-${g2}-stars-easy`), g), '3');
    await page.evaluate(() => restartGame());
    assert.equal(await page.locator('.lvl-btn[data-cq-level="medium"]').isDisabled(), false);
    assert.equal(await page.locator('.lvl-btn[data-cq-level="hard"]').isDisabled(), true);
    assert.deepEqual(errors, []);
  });
}

test('bug/build: wrong answers do not win, retries lower scores, repeated correct input does not award twice', async t=>{
 const{page}=await newPage(t);await page.goto(`${origin}/game-bug.html`);await page.click('.lvl-btn[data-cq-level="easy"]');
 await page.locator('#codeContainer .line').first().click();assert.equal(await page.locator('#resultScreen').getAttribute('class'),'screen');
 await page.evaluate(()=>document.querySelectorAll('#codeContainer .line')[levels.easy.bugIndex].click());
 await page.waitForSelector('#resultScreen.active');assert.equal(await page.locator('#scoreDisplay').textContent(),'25');
 await page.evaluate(()=>check(levels.easy.bugIndex,document.querySelectorAll('#codeContainer .line')[levels.easy.bugIndex]));assert.equal(await page.locator('#scoreDisplay').textContent(),'25');
 await page.goto(`${origin}/game-build.html`);await page.click('.lvl-btn[data-cq-level="easy"]');
 await page.evaluate(()=>{correctSeq.slice().reverse().forEach(c=>[...source.children].find(b=>b.textContent===c).click());check()});
 assert.equal(await page.locator('#scoreDisplay').textContent(),'0');assert.ok(!(await page.locator('#resultScreen').getAttribute('class')).includes('active'));
});

test('quiz and speed: wrong answers do not score, rapid repeat answer is ignored',async t=>{
 const{page}=await newPage(t);await page.goto(`${origin}/game-quiz.html`);await page.click('.lvl-btn[data-cq-level="easy"]');
 await page.evaluate(()=>{const right=optionOrder.indexOf(currentQs[curr].a),wrong=(right+1)%4;checkAns(wrong,document.querySelectorAll('.opt-btn')[wrong]);checkAns(right,document.querySelectorAll('.opt-btn')[right])});
 assert.equal(await page.locator('#score').textContent(),'0');assert.match(await page.locator('#quizLearning').textContent(),/الإجابة الصحيحة/);
 await page.goto(`${origin}/game-speed.html`);await page.click('.lvl-btn[data-cq-level="easy"]');
 await page.evaluate(()=>{ans(!currentQs[curr].a);ans(currentQs[curr].a)});assert.equal(await page.locator('#score').textContent(),'0');
 await page.click("#continueAnswer");await page.waitForFunction(()=>curr===1);await page.evaluate(()=>{ans(currentQs[curr].a);ans(currentQs[curr].a)});assert.equal(await page.locator('#score').textContent(),'12');
});
