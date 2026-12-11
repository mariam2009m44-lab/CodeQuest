const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

const SLUGS = [
  "what-is-programming",
  "age-to-start",
  "first-language",
  "30-day-plan",
  "beginner-mistakes",
  "parents-guide",
  "first-project",
  "learn-from-phone",
];
const ARTICLES = SLUGS.map((s) => "articles/" + s + ".html");
const ALL_PAGES = ["articles/index.html", "projects-showcase.html", ...ARTICLES];

const strip = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

const words = (html) => strip(html).split(" ").filter(Boolean).length;

test("articles: the hub and the eight articles are real, indexable pages in the sitemap", () => {
  const sitemap = read("sitemap.xml");
  for (const page of ALL_PAGES) {
    assert.ok(fs.existsSync(path.join(root, page)), page + " must exist");
    const s = read(page);
    assert.ok(/<html lang="ar" dir="rtl">/.test(s), page + " must be Arabic RTL");
    assert.ok(!/name="robots" content="[^"]*noindex/.test(s), page + " must stay indexable");
    assert.ok(
      /rel="canonical" href="https:\/\/codequest-mu-six\.vercel\.app\//.test(s),
      page + " needs a canonical URL on the canonical host"
    );
    assert.ok(/name="description" content="[^"]{40,}"/.test(s), page + " needs an Arabic description");
    assert.ok(/property="og:title"/.test(s), page + " needs og:title");
    assert.ok(/<title>[^<]{10,}<\/title>/.test(s), page + " needs a real title");
    const loc = page === "articles/index.html" ? "/articles/" : "/" + page;
    assert.ok(sitemap.includes(loc), page + " must be listed in the sitemap");
  }
  assert.ok(sitemap.includes("/articles/"), "the articles hub is in the sitemap");
});

test("articles: every article carries real written content, a table of contents and a contextual next step", () => {
  const hub = read("articles/index.html");
  for (const page of ARTICLES) {
    const s = read(page);
    const body = s.slice(
      s.indexOf('<article class="cq-article-body">'),
      s.indexOf('class="cq-article-next"')
    );
    assert.ok(body.length > 4000, page + " needs a substantial body");
    assert.ok(words(body) >= 600, page + " needs at least 600 words of text, got " + words(body));
    const h2 = [...body.matchAll(/<h2 id="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(h2.length >= 4, page + " needs at least four sections");
    // The table of contents must point at the sections that exist, in order.
    const toc = [...s.matchAll(/<a href="#([^"]+)">/g)].map((m) => m[1]);
    assert.deepEqual(toc, h2, page + " table of contents must match the section ids");
    // Every article ends with its own route back into the platform, not a shared banner.
    const cta = s.slice(s.indexOf('class="cq-article-next"'));
    assert.ok(/class="cq-article-next__eyebrow"/.test(cta), page + " needs the next-step block");
    const primary = cta.match(/cq-art-btn cq-art-btn--primary" href="([^"]+)"/);
    assert.ok(primary, page + " needs a primary next step");
    assert.ok(/^(\.\.\/|https:)/.test(primary[1]), page + " next step must lead into the platform");
    assert.ok(hub.includes(page.replace("articles/", "")), page + " must be linked from the hub");
    // Structured data so the page is eligible for a rich result.
    assert.ok(/"@type":"Article"/.test(s), page + " needs Article structured data");
  }
  // The eight next steps are not the same link repeated.
  const targets = new Set(
    ARTICLES.map((p) => {
      const s = read(p);
      const cta = s.slice(s.indexOf('class="cq-article-next"'));
      return cta.match(/cq-art-btn cq-art-btn--primary" href="([^"]+)"/)[1];
    })
  );
  assert.ok(targets.size >= 5, "the articles must route to different places, got " + [...targets].join(", "));
});

test("articles: the ad placement is a marked, empty container and nothing else was added", () => {
  for (const page of ARTICLES) {
    const s = read(page);
    const slots = s.match(/class="cq-ad-slot"/g) || [];
    assert.equal(slots.length, 1, page + " reserves exactly one ad container");
    assert.match(s, /<!-- ad-slot: article-inline/, page + " must mark the slot with a comment");
    const container = s.match(/<div class="cq-ad-slot"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(container, page + " ad container must be well formed");
    const inner = container[1].replace(/<!--[\s\S]*?-->/g, "").trim();
    assert.equal(inner, "", page + " ad container must stay empty until ads are approved");
    assert.ok(/aria-hidden="true"/.test(container[0]), page + " the empty slot stays out of the accessibility tree");
  }
  // No advertising, analytics or third-party script anywhere in the new layer.
  for (const page of ALL_PAGES) {
    const s = read(page);
    assert.ok(!/adsbygoogle|googlesyndication|doubleclick|googletagmanager|google-analytics|gtag\(/i.test(s), page + " must load no ad or tracking script");
    assert.ok(!/<script[^>]+src="https?:/i.test(s), page + " must not load a remote script");
    assert.ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(s), page + " must not call a font host");
    assert.ok(!/document\.cookie\s*=/.test(s), page + " must not set cookies");
  }
  // The legal pages still say there are no ads, and that stays true.
  assert.match(read("cookies.html"), /لا يضع موقع CodeQuest أي ملفات تعريف ارتباط/);
});

test("articles: every local link and asset resolves", () => {
  for (const page of ALL_PAGES) {
    const s = read(page);
    const refs = [
      ...[...s.matchAll(/href="([^"]+)"/g)].map((m) => m[1]),
      ...[...s.matchAll(/src="([^"]+)"/g)].map((m) => m[1]),
    ];
    for (const ref of refs) {
      if (/^(https?:|mailto:|tel:|#|data:)/.test(ref)) continue;
      const target = path.resolve(path.dirname(path.join(root, page)), ref.split("#")[0].split("?")[0]);
      assert.ok(fs.existsSync(target), page + " links a missing file: " + ref);
    }
  }
});

test("articles: the hub is wired to the platform, and the public navigation points at the new layer", () => {
  const hub = read("articles/index.html");
  assert.ok(hub.includes("../placement.html"), "the hub links the placement test");
  assert.ok(hub.includes("../projects-showcase.html"), "the hub links the projects showcase");
  for (const lang of ["Py", "JS", "C++", "Java"]) assert.ok(hub.includes(">" + lang + "<"), "the hub lists the " + lang + " track");
  const index = read("index.html");
  assert.ok(/<a href="articles\/index\.html">المقالات<\/a>/.test(index), "the home navigation carries the articles entry");
  assert.ok(/<a href="projects-showcase\.html">/.test(index), "the home navigation carries the showcase entry");
  for (const page of ["privacy.html", "terms.html", "cookies.html", "contact.html", "resources.html", "parent.html", "placement.html", "login.html", "signup.html", "academy-hub.html", "learning-studio/verify.html"]) {
    const s = read(page);
    const prefix = page.includes("/") ? "../" : "";
    assert.ok(s.includes('href="' + prefix + 'articles/index.html"'), page + " must link the articles section");
  }
});

test("projects showcase: a public page that works before any submission exists", () => {
  const s = read("projects-showcase.html");
  assert.match(s, /<h1>معرض <span>مشاريع الطلاب<\/span><\/h1>/);
  assert.match(s, /class="cq-showcase-empty"/, "the empty state is part of the page");
  assert.match(s, /لم تُنشر مشاريع طلاب بعد/, "the page says plainly that nothing is published yet");
  assert.match(s, /نموذج توضيحي/, "the sample card is labelled as a sample, not a real project");
  assert.match(s, /articles\/first-project\.html/, "the showcase routes to the first-project article");
  assert.match(s, /href="signup\.html"/, "the showcase offers a real way in");
  // Nothing personal is published, and the gated projects page is only linked, never opened.
  assert.ok(!/mailto:/.test(s), "the showcase publishes no contact address");
  assert.ok(!/href="projects\.html"/.test(s), "the showcase does not link the sign-in-only projects page as if it were public");
  const projects = read("projects.html");
  assert.ok(/name="robots" content="[^"]*noindex/.test(projects), "the signed-in projects page stays out of search");
  for (const gated of ["languages.html", "learning.html", "dashboard.html", "projects.html"]) {
    assert.ok(/name="robots" content="[^"]*noindex/.test(read(gated)), gated + " must stay noindex");
  }
});

test("articles: the pages render without sideways scroll and keep the empty ad slot invisible", async () => {
  const b = await chromium.launch();
  try {
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css",
      ".js": "text/javascript",
      ".woff2": "font/woff2",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".webp": "image/webp",
      ".json": "application/json",
    };
    for (const width of [390, 1440]) {
      for (const page of ["articles/index.html", "articles/first-project.html", "projects-showcase.html"]) {
        const p = await b.newPage({ viewport: { width, height: 900 } });
        await p.route("**/*", async (route) => {
          const u = new URL(route.request().url());
          if (u.origin !== "http://fixture") return route.abort();
          try {
            return route.fulfill({
              contentType: types[path.extname(u.pathname)] || "application/octet-stream",
              body: fs.readFileSync(root + u.pathname),
            });
          } catch (e) {
            return route.fulfill({ status: 404 });
          }
        });
        await p.goto("http://fixture/" + page, { waitUntil: "load" });
        await p.waitForTimeout(400);
        const info = await p.evaluate(() => {
          const slot = document.querySelector(".cq-ad-slot");
          return {
            overflow: document.documentElement.scrollWidth - window.innerWidth,
            h1: (document.querySelector("h1") || {}).textContent || "",
            font: getComputedStyle(document.querySelector("h1")).fontFamily,
            slotVisible: slot ? slot.getBoundingClientRect().height > 0 : null,
          };
        });
        assert.ok(info.overflow <= 1, page + " at " + width + "px scrolls sideways by " + info.overflow + "px");
        assert.ok(info.h1.trim().length > 6, page + " renders a headline");
        assert.match(info.font, /Cairo/, page + " uses the site font");
        if (info.slotVisible !== null) {
          assert.equal(info.slotVisible, false, page + " keeps the empty ad slot invisible");
        }
        await p.close();
      }
    }
  } finally {
    await b.close();
  }
});
