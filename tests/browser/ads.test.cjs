const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

const SLUGS = ["what-is-programming", "age-to-start", "first-language", "30-day-plan",
  "beginner-mistakes", "parents-guide", "first-project", "learn-from-phone"];
const ARTICLES = SLUGS.map((s) => "articles/" + s + ".html");
const PUBLIC_PAGES = ["articles/index.html", ...ARTICLES, "resources.html", "projects-showcase.html"];
const GATED = ["languages.html", "learning.html", "dashboard.html", "projects.html",
  "login.html", "signup.html", "quiz.html", "progress.html", "profile.html"];

const PLACEMENTS = { "articles/index.html": "articles-hub", "resources.html": "resources",
  "projects-showcase.html": "projects-showcase" };
for (const a of ARTICLES) PLACEMENTS[a] = "article-inline";

const ADS_CLIENT = "ca-pub-9878389214126283";
const ADS_LOADER = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + ADS_CLIENT;

const types = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp",
  ".avif": "image/avif", ".json": "application/json" };

const GOOGLE = /googlesyndication|doubleclick|googleadservices|googletagmanager|google-analytics|adservice\.google/i;

test("ads: the AdSense site code sits in the eleven public pages and nowhere else", () => {
  assert.match(read("ads.txt"), /pub-9878389214126283/, "ads.txt carries the publisher id");
  const cfg = read("js/ads-config.js");
  assert.match(cfg, /enabled:\s*false/, "the in-page slot switch ships off");
  assert.match(cfg, /client:\s*"ca-pub-9878389214126283"/, "the publisher id is the account's");
  for (const name of Object.values(PLACEMENTS)) {
    assert.ok(cfg.includes('"' + name + '"'), "the config has an entry for the " + name + " placement");
  }
  // Each public content page carries the site code once, in the plain AdSense form.
  for (const page of PUBLIC_PAGES) {
    const s = read(page);
    const hits = s.match(/googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-9878389214126283/g) || [];
    assert.equal(hits.length, 1, page + " carries the AdSense site code exactly once");
    assert.ok(s.includes('src="' + ADS_LOADER + '"'), page + " loads the site code with the account id");
    assert.ok(/<script async src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-9878389214126283" crossorigin="anonymous"><\/script>/.test(s),
      page + " uses the async, anonymous-crossorigin form AdSense publishes");
  }
  // No other page in the site carries it.
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(html|js|cjs|css|md|json|xml|txt)$/.test(entry.name)) files.push(path.relative(root, full));
    }
  };
  walk(root);
  const carriers = files.filter((f) => /adsbygoogle\.js\?client=/.test(read(f)) && !/^(tests|docs)\//.test(f));
  assert.deepEqual(carriers.sort(), PUBLIC_PAGES.slice().sort(),
    "the AdSense site code lives in the eleven public content pages only");
});

test("ads: the eleven public pages carry one slot each and the gated pages carry none", () => {
  for (const page of PUBLIC_PAGES) {
    const s = read(page);
    const slots = s.match(/class="cq-ad-slot"/g) || [];
    assert.equal(slots.length, 1, page + " has exactly one ad slot");
    assert.ok(s.includes('data-cq-ad-slot="' + PLACEMENTS[page] + '"'), page + " names its placement");
    assert.ok(/class="cq-ad-slot"[^>]*aria-hidden="true"/.test(s), page + " keeps the empty slot out of the accessibility tree");
    assert.ok(s.includes("js/ads-config.js"), page + " loads the switch");
    assert.ok(s.includes("js/ads.js"), page + " loads the slot renderer");
    assert.ok(s.includes("css/ads.css"), page + " loads the slot styles");
    const remote = [...s.matchAll(/<script[^>]+src="(https?:[^"]+)"/gi)].map((m) => m[1]);
    assert.deepEqual(remote, [ADS_LOADER], page + " loads the AdSense site code and no other remote script");
    // The container must be empty: no ad unit is written into the HTML.
    const container = s.match(/<div class="cq-ad-slot"[^>]*>([\s\S]*?)<\/div>/)[1].replace(/<!--[\s\S]*?-->/g, "").trim();
    assert.equal(container, "", page + " leaves the slot empty");
  }
  for (const gated of GATED) {
    const s = read(gated);
    assert.ok(!s.includes("js/ads.js") && !s.includes("js/ads-config.js"),
      gated + " must not load the ad code at all");
    assert.ok(!/adsbygoogle|googlesyndication/i.test(s), gated + " must carry no ad code of its own");
  }
});

test("ads: with the slot switch off the public pages load the site code once and render no unit", async () => {
  const b = await chromium.launch();
  try {
    for (const width of [390, 1440]) {
      for (const page of PUBLIC_PAGES) {
        const p = await b.newPage({ viewport: { width, height: 900 } });
        const external = [];
        await p.route("**/*", async (route) => {
          const u = new URL(route.request().url());
          if (u.origin !== "http://fixture") { external.push(u.href); return route.abort(); }
          try {
            return route.fulfill({ contentType: types[path.extname(u.pathname)] || "application/octet-stream",
              body: fs.readFileSync(root + u.pathname) });
          } catch (e) { return route.fulfill({ status: 404 }); }
        });
        await p.goto("http://fixture/" + page, { waitUntil: "load" });
        await p.waitForTimeout(300);
        const info = await p.evaluate(() => {
          const slot = document.querySelector(".cq-ad-slot");
          const before = {
            height: document.documentElement.scrollHeight,
            h1: document.querySelector("h1") ? document.querySelector("h1").getBoundingClientRect().top : null,
            main: document.querySelector("main") ? document.querySelector("main").getBoundingClientRect().bottom : null,
          };
          const cs = slot ? getComputedStyle(slot) : null;
          const display = cs ? cs.display : "missing";
          const box = slot ? slot.getBoundingClientRect() : null;
          if (slot) slot.remove();
          return {
            ads: document.querySelectorAll("ins.adsbygoogle").length,
            display,
            slotHeight: box ? box.height : null,
            before,
            after: { height: document.documentElement.scrollHeight },
          };
        });
        // The only request the ad install adds is the AdSense site code itself.
        const adRequests = external.filter((u) => GOOGLE.test(u));
        assert.equal(adRequests.length, 1, page + " requests the AdSense site code once, got " + JSON.stringify(adRequests));
        assert.match(adRequests[0], /pagead\/js\/adsbygoogle\.js\?client=ca-pub-9878389214126283/,
          page + " requests the loader with the account id, got " + adRequests[0]);
        for (const u of external) {
          assert.match(u, /gstatic\.com\/firebasejs\/|googlesyndication\.com\/pagead\/js\/adsbygoogle\.js/,
            page + " loads an unexpected external resource: " + u);
        }
        assert.equal(info.ads, 0, page + " renders no ad unit");
        assert.equal(info.display, "none", page + " hides the empty slot");
        assert.equal(info.slotHeight, 0, page + " gives the empty slot no height");
        assert.equal(info.before.height, info.after.height,
          page + " at " + width + "px changes height when the slot markup is removed");
        await p.close();
      }
    }
  } finally { await b.close(); }
});

test("ads: with the slot switch on the slot is filled and the loader is not requested twice", async () => {
  const b = await chromium.launch();
  try {
    for (const page of ["articles/index.html", "articles/first-project.html", "resources.html"]) {
      const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
      const external = [];
      await p.route("**/*", async (route) => {
        const u = new URL(route.request().url());
        if (u.origin !== "http://fixture") { external.push(u.href); return route.abort(); }
        if (u.pathname === "/js/ads-config.js") {
          const body = read("js/ads-config.js")
            .replace("enabled: false", "enabled: true")
            .replace(/"articles-hub": ""/, '"articles-hub": "1111111111"')
            .replace(/"article-inline": ""/, '"article-inline": "2222222222"')
            .replace(/"resources": ""/, '"resources": "3333333333"')
            .replace(/"projects-showcase": ""/, '"projects-showcase": "4444444444"');
          return route.fulfill({ contentType: "text/javascript", body });
        }
        try {
          return route.fulfill({ contentType: types[path.extname(u.pathname)] || "application/octet-stream",
            body: fs.readFileSync(root + u.pathname) });
        } catch (e) { return route.fulfill({ status: 404 }); }
      });
      await p.goto("http://fixture/" + page, { waitUntil: "load" });
      await p.waitForTimeout(300);
      const info = await p.evaluate(() => {
        const slot = document.querySelector(".cq-ad-slot");
        const ins = document.querySelector("ins.adsbygoogle");
        return {
          state: slot && slot.getAttribute("data-state"),
          hidden: slot && slot.getAttribute("aria-hidden"),
          height: slot ? slot.getBoundingClientRect().height : 0,
          client: ins && ins.getAttribute("data-ad-client"),
          unit: ins && ins.getAttribute("data-ad-slot"),
        };
      });
      assert.equal(info.state, "on", page + " fills the slot when the switch is on");
      assert.equal(info.hidden, null, page + " exposes the filled slot");
      assert.ok(info.height >= 250, page + " reserves a real box for the ad, got " + info.height);
      assert.equal(info.client, "ca-pub-9878389214126283", page + " uses the account publisher id");
      assert.match(String(info.unit), /^\d{10}$/, page + " passes the configured unit id");
      const adRequests = external.filter((u) => GOOGLE.test(u));
      assert.equal(adRequests.length, 1, page + " keeps one loader on the page, got " + JSON.stringify(adRequests));
      assert.match(adRequests[0], /googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=ca-pub-9878389214126283/,
        page + " requests the AdSense loader with the account id, got " + adRequests[0]);
      await p.close();
    }
  } finally { await b.close(); }
});
