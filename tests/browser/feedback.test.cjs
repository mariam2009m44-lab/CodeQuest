const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".avif": "image/avif",
  ".woff2": "font/woff2", ".json": "application/json" };

const MESSAGES = {
  rating: "اختر تقييمك من ١٠ أولًا.",
  message: "اكتب رسالتك في خانة الرسالة.",
  sent: "وصلت رسالتك. شكرًا لك، سنقرأها.",
  failed: "لم تُرسل الرسالة. تحقّق من اتصالك وحاول مرة أخرى.",
  rate: "وصلتنا رسائل كثيرة من هذا الجهاز اليوم. حاول غدًا."
};

async function open(browser, { reply = { status: 200, body: { success: true, id: "fb:test" } }, theme = "dark" } = {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  await page.addInitScript((t) => { try { localStorage.setItem("cq_theme", t); } catch (e) {} }, theme);
  const posts = [];
  const external = [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/feedback") {
      posts.push({ url: route.request().url(), body: JSON.parse(route.request().postData() || "{}") });
      if (reply.status === 0) return route.abort();
      return route.fulfill({ status: reply.status, contentType: "application/json", body: JSON.stringify(reply.body) });
    }
    if (url.origin !== "http://fixture") { external.push(url.href); return route.abort(); }
    try {
      return route.fulfill({ contentType: TYPES[path.extname(url.pathname)] || "application/octet-stream",
        body: fs.readFileSync(root + url.pathname) });
    } catch (e) { return route.fulfill({ status: 404 }); }
  });
  await page.goto("http://fixture/contact.html", { waitUntil: "load" });
  await page.waitForTimeout(300);
  return { page, posts, external };
}

test("feedback: the form is on the contact page, with ten rating buttons and nothing loaded from outside", () => {
  const s = read("contact.html");
  assert.match(s, /<form class="fb-form" id="feedbackForm"/, "contact.html carries the form");
  assert.match(s, /<h2>قل لنا ما رأيك<\/h2>/, "the section has its heading");
  const ratings = s.match(/name="rating" value="(\d+)"/g) || [];
  assert.equal(ratings.length, 10, "ten rating buttons");
  for (let i = 1; i <= 10; i++) assert.ok(s.includes('name="rating" value="' + i + '"'), "rating " + i);
  assert.match(s, /id="fbMessage"/, "a message field");
  assert.match(s, /id="fbName"[^>]*maxlength="60"/, "an optional name, capped");
  assert.match(s, /id="fbContact"[^>]*maxlength="120"/, "an optional contact, capped");
  assert.match(s, /class="fb-trap"[^>]*aria-hidden="true"/, "the honeypot is hidden from people");
  assert.match(s, /href="css\/feedback\.css"/, "the form styles load");
  assert.match(s, /src="js\/feedback\.js"/, "the form script loads");
  assert.ok(!/<script[^>]+src="https?:/i.test(s), "no remote script on the page");
  assert.match(s, /لا تكتب كلمة مرور/, "the form warns against secrets");
});

test("feedback: the page and the script name the platform endpoint and nothing else", () => {
  const js = read("js/feedback.js");
  assert.match(js, /https:\/\/codequest\.mariam2009m44\.workers\.dev\/api\/feedback/, "posts to the platform worker");
  const hosts = js.match(/https?:\/\/[a-z0-9.-]+/gi) || [];
  assert.deepEqual([...new Set(hosts)], ["https://codequest.mariam2009m44.workers.dev"], "one host only");
  assert.ok(!/document\.cookie/.test(js), "the form sets no cookie");
  assert.ok(!/localStorage|sessionStorage|indexedDB/.test(js), "the form stores nothing in the browser");
});

test("feedback: the disclosure is published next to the form and on the cookies page", () => {
  // The privacy page is edited in the same release by the agent that owns it, so
  // this file only guards the parts this patch writes.
  const contact = read("contact.html");
  assert.match(contact, /يُحفظ في قاعدة بيانات المنصة ويصل إلى إدارة المنصة/, "contact says where the note goes");
  const cookies = read("cookies.html");
  assert.match(cookies, /نموذج «قل لنا ما رأيك»[^<]*لا يخزّن شيئًا في متصفحك/, "cookies says the form stores nothing locally");
});

test("feedback: a submission without a rating or with a short message is stopped before any request", async () => {
  const b = await chromium.launch();
  try {
    const { page, posts } = await open(b);
    await page.click(".fb-submit");
    await page.waitForTimeout(200);
    assert.equal((await page.textContent("#fbStatus")).trim(), MESSAGES.rating);
    assert.equal(posts.length, 0, "nothing is sent without a rating");

    await page.check('input[name="rating"][value="9"]');
    await page.fill("#fbMessage", "قصير");
    await page.click(".fb-submit");
    await page.waitForTimeout(200);
    assert.equal((await page.textContent("#fbStatus")).trim(), MESSAGES.message);
    assert.equal(posts.length, 0, "nothing is sent with a short message");
    await page.close();
  } finally { await b.close(); }
});

test("feedback: a real submission reaches the endpoint with the rating and the message, and the form reports success", async () => {
  const b = await chromium.launch();
  try {
    const { page, posts, external } = await open(b);
    await page.waitForTimeout(3200); // a person takes longer than three seconds to fill this in
    await page.check('input[name="kind"][value="suggestion"]');
    await page.check('input[name="rating"][value="8"]');
    await page.fill("#fbMessage", "الدروس واضحة، وأتمنى تمارين أكثر في نهاية كل درس.");
    await page.fill("#fbName", "طالب");
    await page.fill("#fbContact", "student@example.test");
    await page.click(".fb-submit");
    await page.waitForTimeout(500);

    assert.equal(posts.length, 1, "exactly one request");
    const body = posts[0].body;
    assert.equal(body.kind, "suggestion");
    assert.equal(body.rating, 8);
    assert.equal(body.message, "الدروس واضحة، وأتمنى تمارين أكثر في نهاية كل درس.");
    assert.equal(body.name, "طالب");
    assert.equal(body.contact, "student@example.test");
    assert.equal(body.page, "/contact.html");
    assert.equal(body.website, "", "the honeypot travels empty");
    assert.ok(body.elapsedMs >= 3000, "the time on the form is reported, got " + body.elapsedMs);
    assert.equal((await page.textContent("#fbStatus")).trim(), MESSAGES.sent);
    assert.equal(await page.inputValue("#fbMessage"), "", "the form is cleared after a successful send");
    // The app shell already loads the Firebase SDK from gstatic; the form adds nothing.
    for (const url of external) assert.match(url, /gstatic\.com\/firebasejs\//, "unexpected external request: " + url);
    await page.close();
  } finally { await b.close(); }
});

test("feedback: a refused or failed send says so and keeps what the visitor wrote", async () => {
  const b = await chromium.launch();
  try {
    for (const [reply, expected] of [
      [{ status: 429, body: { success: false, message: "rate" } }, MESSAGES.rate],
      [{ status: 503, body: { success: false, message: "no_store" } }, MESSAGES.failed],
      [{ status: 0, body: {} }, MESSAGES.failed]
    ]) {
      const { page } = await open(b, { reply });
      await page.waitForTimeout(3200);
      await page.check('input[name="rating"][value="6"]');
      await page.fill("#fbMessage", "لم يفتح درس الأسبوع الثاني على الهاتف.");
      await page.click(".fb-submit");
      await page.waitForTimeout(400);
      assert.equal((await page.textContent("#fbStatus")).trim(), expected, "reply " + reply.status);
      assert.equal(await page.inputValue("#fbMessage"), "لم يفتح درس الأسبوع الثاني على الهاتف.",
        "the message is kept so nothing is retyped");
      await page.close();
    }
  } finally { await b.close(); }
});

test("feedback: the form reads properly in both themes at 390 and 1440, with a legible submit button", async () => {
  const b = await chromium.launch();
  try {
    for (const theme of ["dark", "light"]) {
      for (const width of [390, 1440]) {
        const page = await b.newPage({ viewport: { width, height: 900 } });
        await page.addInitScript((t) => { try { localStorage.setItem("cq_theme", t); } catch (e) {} }, theme);
        await page.route("**/*", async (route) => {
          const url = new URL(route.request().url());
          if (url.origin !== "http://fixture") return route.abort();
          try {
            return route.fulfill({ contentType: TYPES[path.extname(url.pathname)] || "application/octet-stream",
              body: fs.readFileSync(root + url.pathname) });
          } catch (e) { return route.fulfill({ status: 404 }); }
        });
        await page.goto("http://fixture/contact.html", { waitUntil: "load" });
        await page.evaluate(() => document.querySelector("#feedback").scrollIntoView({ block: "start" }));
        await page.waitForTimeout(300);
        const info = await page.evaluate(() => {
          const parse = (v) => { const m = String(v).match(/rgba?\(([^)]+)\)/); if (!m) return null;
            const n = m[1].split(/[,\s/]+/).filter(Boolean).map(Number); return { r: n[0], g: n[1], b: n[2], a: n.length > 3 ? n[3] : 1 }; };
          const lum = (c) => { const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
            return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
          const ratio = (a, b) => { const hi = Math.max(a, b), lo = Math.min(a, b); return (hi + 0.05) / (lo + 0.05); };
          const btn = document.querySelector(".fb-submit");
          const cs = getComputedStyle(btn);
          const label = parse(cs.color), bg = parse(cs.backgroundColor);
          const buttons = [...document.querySelectorAll(".fb-scale span")].map((el) => el.getBoundingClientRect());
          return {
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            contrast: Number(ratio(lum(label), lum(bg)).toFixed(2)),
            ratingCount: buttons.length,
            insideForm: buttons.every((r) => r.left >= -1 && r.right <= window.innerWidth + 1),
            minTouch: Math.min(...buttons.map((r) => Math.min(r.width, r.height)))
          };
        });
        assert.ok(info.overflow <= 1, "contact.html at " + width + "px scrolls sideways by " + info.overflow);
        assert.ok(info.contrast >= 4.5, "the submit label measures " + info.contrast + " in " + theme + " mode");
        assert.equal(info.ratingCount, 10, "ten rating buttons render");
        assert.ok(info.insideForm, "the rating buttons stay inside the page at " + width + "px");
        assert.ok(info.minTouch >= 40, "the rating buttons are big enough to tap, got " + info.minTouch);
        await page.close();
      }
    }
  } finally { await b.close(); }
});
