const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const LEGAL = ["privacy.html", "terms.html", "cookies.html", "contact.html"];
// Public pages a visitor can reach without an account: the footer must carry the legal links.
const PUBLIC_SHELL = [
  "index.html",
  "competitions.html",
  "placement.html",
  "academy-hub.html",
  "academy-registration.html",
  "parent.html",
  "login.html",
  "signup.html",
  "instructor-portal.html",
  "404.html",
  "learning-studio/verify.html",
  "projects-showcase.html",
  "articles/index.html",
  "articles/what-is-programming.html",
];
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

test("legal pages: privacy, terms and contact are indexable, complete and in the sitemap", () => {
  const sm = read("sitemap.xml");
  for (const page of LEGAL) {
    assert.ok(fs.existsSync(path.join(root, page)), page + " must exist");
    const s = read(page);
    assert.ok(/<html lang="ar" dir="rtl">/.test(s), page + " must be Arabic RTL");
    assert.ok(!/name="robots" content="[^"]*noindex/.test(s), page + " must be indexable");
    assert.ok(/rel="canonical" href="https:\/\/codequest-mu-six\.vercel\.app\//.test(s), page + " needs a canonical URL");
    assert.ok(/name="description" content="[^"]{40,}"/.test(s), page + " needs a description");
    assert.ok(/property="og:title"/.test(s), page + " needs og:title");
    assert.ok(/<title>[^<]+<\/title>/.test(s), page + " needs a title");
    assert.ok(/class="legal-header"/.test(s), page + " needs the site header");
    assert.ok(/class="legal-footer"/.test(s), page + " needs the site footer");
    for (const other of LEGAL) {
      assert.ok(s.includes('href="' + other + '"'), page + " must link " + other);
    }
    assert.ok(sm.includes("/" + page), page + " must be in the sitemap");
  }
});

test("legal pages: every local link points at a file that exists", () => {
  for (const page of LEGAL) {
    const s = read(page);
    const hrefs = [...s.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
    for (const href of hrefs) {
      if (/^(https?:|mailto:|tel:|#)/.test(href)) continue;
      const target = path.resolve(path.dirname(path.join(root, page)), href.split("#")[0].split("?")[0]);
      assert.ok(fs.existsSync(target), page + " links a missing file: " + href);
    }
  }
});

test("legal pages: the public footer carries the three legal links on every public page", () => {
  for (const page of PUBLIC_SHELL) {
    const s = read(page);
    const prefix = page.includes("/") ? "../" : "";
    // The footer bar may be the shared legal-footer element itself (which now carries this class).
    assert.ok(/class="[^"]*\bcq-legal-footer\b/.test(s), page + " needs the legal footer bar");
    for (const legal of LEGAL) {
      assert.ok(s.includes('href="' + prefix + legal + '"'), page + " footer must link " + legal);
    }
    assert.ok(s.includes(prefix + "css/legal.css"), page + " must load css/legal.css for the footer bar");
  }
});

test("contact page: the only published address is the owner's approved mailto link", () => {
  const EMAIL = "mariam2009m44@gmail.com";
  const found = new Set();
  for (const page of LEGAL) {
    const s = read(page);
    for (const m of s.matchAll(/href="mailto:([^"]+)"/g)) found.add(m[1]);
  }
  assert.deepEqual([...found], [EMAIL], "the legal pages must publish exactly the approved contact address");
  const contact = read("contact.html");
  assert.ok(contact.includes('href="mailto:' + EMAIL + '"'), "contact.html needs a clickable mailto link");
  const stripped = contact.replace(/href="mailto:[^"]*"/g, "").split(EMAIL).join("");
  assert.ok(
    !/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.test(stripped),
    "contact.html must not print any other email address"
  );
});

test("privacy page: states the retention and rights sections the platform actually supports", () => {
  const s = read("privacy.html");
  for (const id of ["what", "why", "where", "retention", "rights", "contact"]) {
    assert.ok(s.includes('id="' + id + '"'), "privacy.html needs the #" + id + " section");
  }
  assert.ok(/آخر تحديث/.test(s), "privacy.html needs a last-updated line");
  // No promises the platform cannot keep today: Firebase functions are not deployed, so nothing is
  // deleted automatically from the app itself.
  assert.ok(!/حذف فوري/.test(s), "privacy.html must not promise instant deletion");
  assert.ok(!/مشفرة/.test(s), "privacy.html must not claim encryption");
});

test("cookies page: describes the storage the site really uses, and says there are no cookies", () => {
  const s = read("cookies.html");
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (["node_modules", ".git", "tests", "docs"].includes(e.name)) return [];
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full);
    return /\.(html|js|mjs)$/.test(e.name) ? [full] : [];
  });
  const cookieWriters = walk(root).filter((f) => /document\.cookie\s*=/.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(cookieWriters, [], "no page may start setting cookies without this page being rewritten");
  assert.ok(/لا تضع أي ملف تعريف ارتباط/.test(s), "cookies.html must scope the no-cookies statement to the lessons and account pages");
  for (const name of ["localStorage", "sessionStorage", "IndexedDB", "Cache Storage", "cody-academy-v11"]) {
    assert.ok(s.includes(name), "cookies.html must name " + name);
  }
  assert.ok(/روابط تابعة/.test(s), "cookies.html needs the affiliate sentence");
  const outbound = s.replace(/https:\/\/(fonts\.googleapis\.com|fonts\.gstatic\.com|codequest-mu-six\.vercel\.app|adssettings\.google\.com|policies\.google\.com)/g, "");
  assert.ok(!/https?:\/\//.test(outbound), "cookies.html must not carry outbound affiliate links yet");
});
