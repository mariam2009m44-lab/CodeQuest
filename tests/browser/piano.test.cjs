const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");

const root = path.join(__dirname, "..", "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".avif": "image/avif",
  ".woff2": "font/woff2", ".json": "application/json", ".ico": "image/x-icon"
};

const FIREBASE = /gstatic\.com\/firebasejs/; // the platform loads Firebase for sign-in, not for the piano

async function open(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  const external = [];
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== "http://fixture") { if (!FIREBASE.test(url.href)) external.push(url.href); return route.abort(); }
    try {
      return route.fulfill({
        contentType: TYPES[path.extname(url.pathname)] || "application/octet-stream",
        body: fs.readFileSync(root + url.pathname)
      });
    } catch (e) { return route.fulfill({ status: 404, body: "" }); }
  });
  await page.goto("http://fixture/piano.html", { waitUntil: "load" });
  await page.waitForTimeout(300);
  return { page, external, errors };
}

function vlq(value) {
  const out = [value & 0x7f];
  let v = value >> 7;
  while (v) { out.unshift((v & 0x7f) | 0x80); v >>= 7; }
  return out;
}

function midiFile(pitches, division = 480) {
  const track = [0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20]; // 120 bpm
  for (const pitch of pitches) {
    track.push(0x00, 0x90, pitch, 0x64);
    track.push(...vlq(division), 0x80, pitch, 0x40);
  }
  track.push(0x00, 0xff, 0x2f, 0x00);
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, (division >> 8) & 0xff, division & 0xff];
  const len = track.length;
  const chunk = [0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff];
  return Buffer.from(header.concat(chunk, track));
}

test("piano: the page uses the shared shell and loads nothing from outside", () => {
  const s = read("piano.html");
  assert.match(s, /<html lang="ar" dir="rtl">/, "Arabic, right to left");
  assert.match(s, /<header class="legal-header">/, "the shared header");
  assert.match(s, /<footer class="legal-footer/, "the shared footer");
  assert.match(s, /href="css\/piano\.css"/, "the piano styles load");
  assert.match(s, /src="js\/piano\.js"/, "the piano script loads");
  assert.match(s, /src="js\/piano-songs\.js"/, "the songs data loads before the script");
  assert.ok(!/<script[^>]+src="https?:/i.test(s), "no remote script");
  assert.ok(!/<link[^>]+rel="stylesheet"[^>]*href="https?:/i.test(s), "no remote stylesheet");
  assert.match(s, /name="robots" content="noindex/, "tool page stays out of search, like the games hub");
  assert.match(s, /أسماء المفاتيح/, "the key-name legend is on the page");
});

test("piano: every bundled song names a real source and its rights", () => {
  const data = read("js/piano-songs.js");
  const win = {};
  new Function("window", data)(win);
  const songs = win.CQ_PIANO_SONGS;
  assert.ok(Array.isArray(songs) && songs.length >= 2, "at least two songs");
  for (const song of songs) {
    assert.ok(song.id && song.title && song.by, song.id + " has a title and an artist");
    assert.match(song.sourceUrl, /^https?:\/\//, song.id + " carries a source URL");
    assert.ok(song.sourceLabel && song.sourceLabel.length > 10, song.id + " says which file the notes came from");
    assert.ok(song.rights && song.rights.length > 8, song.id + " says why we may use it");
    assert.ok(Array.isArray(song.notes) && song.notes.length >= 8, song.id + " has notes");
    for (const note of song.notes) {
      assert.equal(note.length, 2, song.id + " notes are [pitch, length]");
      assert.ok(note[0] >= 48 && note[0] <= 96, song.id + " pitches stay in the piano range");
      assert.ok(note[1] > 0 && note[1] <= 8, song.id + " lengths are sane");
    }
  }
});

test("piano: the first key lights up, a wrong key is refused, the right one advances", async () => {
  const browser = await chromium.launch();
  try {
    const { page, external, errors } = await open(browser);
    assert.deepEqual(external, [], "nothing is fetched from outside the site");
    assert.deepEqual(errors, [], "no script errors");

    const songs = await page.$$eval(".pn-song", (nodes) => nodes.length);
    assert.ok(songs >= 2, "the song list is rendered");

    const lit = await page.$$eval(".is-next", (nodes) => nodes.map((n) => n.dataset.name));
    assert.equal(lit.length, 1, "exactly one key is lit before starting");
    assert.equal(lit[0], "D5", "the first note of the first song is lit");

    const count = () => page.textContent("#noteCount");
    assert.equal(await count(), "٠ / ٤٧", "nothing played yet");

    const wrong = await page.evaluate(() => {
      const litKey = document.querySelector(".is-next");
      const other = [...document.querySelectorAll('.pn-key.is-white')].find((k) => k !== litKey);
      return other.dataset.note;
    });
    await page.click('.pn-key[data-note="' + wrong + '"]');
    await page.waitForTimeout(120);
    assert.equal(await count(), "٠ / ٤٧", "a wrong key does not advance");
    assert.match(await page.textContent("#status"), /المطلوب D5/, "the page says which key is wanted");

    await page.click(".pn-key.is-next");
    await page.waitForTimeout(120);
    assert.equal(await count(), "١ / ٤٧", "the right key advances one step");
    const nextLit = await page.$eval(".is-next", (n) => n.dataset.name);
    assert.equal(nextLit, "G5", "the following note is lit");
    await page.close();
  } finally { await browser.close(); }
});

function noteName(pitch) {
  const letters = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  return letters[((pitch % 12) + 12) % 12] + (Math.floor(pitch / 12) - 1);
}

function sectionStarts(notes, beats) {
  const starts = [0];
  let acc = 0;
  for (let i = 0; i < notes.length; i++) {
    acc += notes[i][1];
    if (acc >= beats && i + 1 < notes.length) { starts.push(i + 1); acc = 0; }
  }
  return starts;
}

test("piano: speed, sections and restart move through the song", async () => {
  const browser = await chromium.launch();
  try {
    const { page } = await open(browser);
    await page.click('.pn-chip[data-speed="0.5"]');
    assert.equal(await page.getAttribute('.pn-chip[data-speed="0.5"]', "aria-pressed"), "true");
    assert.equal(await page.getAttribute('.pn-chip[data-speed="1"]', "aria-pressed"), "false");

    const win = {};
    new Function("window", read("js/piano-songs.js"))(win);
    const notes = win.CQ_PIANO_SONGS[0].notes;
    const starts = sectionStarts(notes, 8);
    const digits = (n) => String(n).replace(/\d/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);

    await page.click("#btnNextSection");
    await page.waitForTimeout(120);
    assert.match(await page.textContent("#sectionLabel"), /المقطع ٢ من/);
    assert.equal(await page.textContent("#noteCount"), digits(starts[1]) + " / ٤٧", "the section jumps to its own first note");
    assert.equal(await page.$eval(".is-next", (n) => n.dataset.name), noteName(notes[starts[1]][0]),
      "the section starts on its own first note");

    await page.click("#btnPrevSection");
    await page.waitForTimeout(120);
    assert.match(await page.textContent("#sectionLabel"), /المقطع ١ من/);
    assert.equal(await page.getAttribute("#btnPrevSection", "disabled"), "", "no section before the first");

    await page.click(".pn-key.is-next");
    await page.waitForTimeout(100);
    await page.click("#btnRestart");
    await page.waitForTimeout(120);
    assert.equal(await page.textContent("#noteCount"), "٠ / ٤٧", "restart clears progress");
    await page.close();
  } finally { await browser.close(); }
});

test("piano: a MIDI file from the device becomes the song, and is not uploaded", async () => {
  const browser = await chromium.launch();
  try {
    const { page, external } = await open(browser);
    const requests = [];
    page.on("request", (r) => requests.push(r.url()));
    await page.setInputFiles("#midiFile", {
      name: "my-tune.mid", mimeType: "audio/midi", buffer: midiFile([72, 74, 76, 77])
    });
    await page.waitForTimeout(400);

    assert.equal(await page.textContent("#noteCount"), "٠ / ٤", "the file's four notes are loaded");
    assert.match(await page.textContent("#songMeta"), /my-tune/, "the file name becomes the song");
    assert.equal(await page.$eval(".is-next", (n) => n.dataset.name), "C5", "the file's first note is lit");
    assert.match(await page.textContent("#midiStatus"), /ما اترفعش|جهازك/, "the page says the file stays on the device");
    assert.deepEqual(requests.filter((u) => !u.startsWith("http://fixture") && !FIREBASE.test(u)),
      [], "the MIDI file was not uploaded anywhere");
    assert.deepEqual(external, [], "nothing went outside the site");
    await page.close();
  } finally { await browser.close(); }
});
