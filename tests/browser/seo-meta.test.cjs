const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

const SLUGS = ["what-is-programming", "age-to-start", "first-language", "30-day-plan",
  "beginner-mistakes", "parents-guide", "first-project", "learn-from-phone"];
const ARTICLES = SLUGS.map((s) => "articles/" + s + ".html");
const PUBLIC_PAGES = ["articles/index.html", ...ARTICLES, "projects-showcase.html",
  "resources.html", "privacy.html", "terms.html", "cookies.html", "contact.html"];

const meta = (html, name) => {
  const m = html.match(new RegExp('<meta name="' + name + '" content="([^"]*)">'));
  return m ? m[1] : null;
};
const og = (html, prop) => {
  const m = html.match(new RegExp('<meta property="' + prop + '" content="([^"]*)">'));
  return m ? m[1] : null;
};
const ld = (html) => {
  const out = [];
  for (const block of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    const data = JSON.parse(block[1]);
    for (const node of data["@graph"] || [data]) out.push(node);
  }
  return out;
};

test("seo: every public page carries one title, one description, a canonical and matching social tags", () => {
  for (const page of PUBLIC_PAGES) {
    const s = read(page);
    const title = (s.match(/<title>([^<]*)<\/title>/) || [])[1];
    assert.ok(title && title.length >= 20 && title.length <= 70, page + " needs a title of 20-70 characters");
    const desc = meta(s, "description");
    assert.ok(desc && desc.length >= 100 && desc.length <= 165, page + " needs a description of 100-165 characters");
    assert.match(s, /<link rel="canonical" href="https:\/\/codequest-mu-six\.vercel\.app\//, page + " needs an absolute canonical");
    assert.equal(og(s, "og:title"), title, page + " og:title must match the title");
    assert.equal(og(s, "og:description"), desc, page + " og:description must match the description");
    assert.ok(og(s, "og:image"), page + " needs og:image");
    assert.ok(og(s, "og:url"), page + " needs og:url");
    assert.equal(og(s, "og:locale"), "ar_AR", page + " needs og:locale ar_AR");
    assert.equal(meta(s, "twitter:card"), ARTICLES.includes(page) || page === "articles/index.html"
      ? "summary_large_image" : "summary", page + " needs the right twitter card type");
    assert.equal(meta(s, "twitter:title"), title, page + " twitter:title must match the title");
    assert.equal(meta(s, "twitter:description"), desc, page + " twitter:description must match the description");
    assert.equal(meta(s, "twitter:image"), og(s, "og:image"), page + " twitter:image must match og:image");
    assert.ok(!/name="robots" content="[^"]*noindex/.test(s), page + " stays indexable");
  }
});

test("seo: the eight articles publish Article structured data with a named author and both dates", () => {
  for (const page of ARTICLES) {
    const s = read(page);
    const nodes = ld(s);
    const article = nodes.find((n) => n["@type"] === "Article");
    assert.ok(article, page + " needs Article structured data");
    assert.equal(article.author["@type"], "Person", page + " names a person as the author");
    assert.equal(article.author.name, "مريم فؤاد", page + " publishes the approved author name");
    assert.deepEqual(Object.keys(article.author).sort(), ["@type", "name"],
      page + " publishes no author detail beyond the name");
    assert.equal(article.publisher["@type"], "Organization", page + " keeps the organisation as publisher");
    assert.equal(article.publisher.name, "CodeQuest", page + " keeps CodeQuest as publisher");
    assert.match(article.datePublished, /^\d{4}-\d{2}-\d{2}$/, page + " needs datePublished");
    assert.match(article.dateModified, /^\d{4}-\d{2}-\d{2}$/, page + " needs dateModified");
    assert.ok(article.image && article.headline && article.description, page + " needs image, headline and description");
    assert.equal(og(s, "og:type"), "article", page + " is an og:article");
    assert.equal(og(s, "article:published_time"), article.datePublished, page + " og published time must match the JSON-LD");
    assert.equal(og(s, "article:modified_time"), article.dateModified, page + " og modified time must match the JSON-LD");
    // The visible heading and the structured headline say the same thing.
    const h1 = (s.match(/<h1>([\s\S]*?)<\/h1>/) || [])[1].replace(/<[^>]+>/g, "").trim();
    assert.equal(article.headline, h1, page + " headline must match the h1");
  }
});

test("seo: the articles hub lists the same headlines and resources routes into the academy", () => {
  const hub = read("articles/index.html");
  const collection = ld(hub).find((n) => n["@type"] === "CollectionPage");
  assert.ok(collection && collection.hasPart.length === 8, "the hub lists all eight articles");
  for (const part of collection.hasPart) {
    const slug = part.url.split("/").pop().replace(".html", "");
    const article = ld(read("articles/" + slug + ".html")).find((n) => n["@type"] === "Article");
    assert.equal(part.headline, article.headline, slug + " headline in the hub must match the article");
  }
  const resources = read("resources.html");
  assert.match(resources, /href="signup\.html"/, "resources links signup");
  assert.match(resources, /href="placement\.html"/, "resources links the placement test");
  assert.ok(!/<a[^>]+href="https?:/.test(resources), "resources still links nothing external");
});
