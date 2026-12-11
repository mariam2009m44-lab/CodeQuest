/* =========================================
   CodeQuest · بيانو كودي
   ------------------------------------------------------------
   الفكرة: الأغنية بتتفتح كنغمات مرتبة (نغمة + مدة). الصفحة
   تنوّر المفتاح الجاي وتستنى لحد ما المستخدم يدوس عليه،
   فمفيش حاجة لازم يحفظها ولا يقرا نوتة.

   قواعد ثابتة:
   - النغمات المرفوعة في js/piano-songs.js لها مصدر مكتوب.
     لا نولّد نغمة من الذاكرة هنا.
   - ملف MIDI بيتقرا على جهاز المستخدم، ما بيترفعش لأي مكان.
   - الصفحة تشتغل من غير سيرفر: كل حاجة محلية.
========================================= */
(function () {
  "use strict";

  var LETTERS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  var ARABIC = {
    "C": "دو", "C#": "دو♯", "D": "ري", "D#": "ري♯", "E": "مي", "F": "فا",
    "F#": "فا♯", "G": "صول", "G#": "صول♯", "A": "لا", "A#": "لا♯", "B": "سي"
  };
  var WHITE_PC = [0, 2, 4, 5, 7, 9, 11];
  var KEY_CODES = ["KeyA", "KeyW", "KeyS", "KeyE", "KeyD", "KeyF", "KeyT", "KeyG",
    "KeyY", "KeyH", "KeyU", "KeyJ", "KeyK", "KeyO", "KeyL", "KeyP", "Semicolon"];

  function pc(pitch) { return ((pitch % 12) + 12) % 12; }
  function isWhite(pitch) { return WHITE_PC.indexOf(pc(pitch)) !== -1; }
  function noteName(pitch) { return LETTERS[pc(pitch)] + (Math.floor(pitch / 12) - 1); }
  function noteAr(pitch) { return ARABIC[LETTERS[pc(pitch)]]; }
  function midiToHz(pitch) { return 440 * Math.pow(2, (pitch - 69) / 12); }

  var el = {};
  var state = {
    songs: [],
    song: null,
    notes: [],
    idx: 0,
    speed: 1,
    running: false,
    listening: false,
    timers: [],
    sections: [],
    ctx: null,
    midiTracks: null,
    keyMap: {}
  };

  /* ---------------- الصوت ---------------- */
  function audioContext() {
    if (state.ctx) {
      if (state.ctx.state === "suspended" && state.ctx.resume) state.ctx.resume();
      return state.ctx;
    }
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try { state.ctx = new Ctx(); } catch (e) { state.ctx = null; }
    return state.ctx;
  }

  function playNote(pitch, seconds) {
    var ctx = audioContext();
    if (!ctx) return;
    var dur = Math.max(0.22, seconds || 0.45);
    try {
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = midiToHz(pitch);
      var t = ctx.currentTime;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.26, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.05);
    } catch (e) { /* الصوت مش أساسي: الصفحة تشتغل من غيره */ }
  }

  /* ---------------- النغمات ---------------- */
  function sectionsOf(notes, beatsPerSection) {
    var out = [];
    var from = 0;
    var acc = 0;
    for (var i = 0; i < notes.length; i++) {
      acc += notes[i][1];
      var last = i === notes.length - 1;
      if (acc >= beatsPerSection || last) {
        out.push({ from: from, to: i });
        from = i + 1;
        acc = 0;
      }
    }
    if (!out.length) out.push({ from: 0, to: 0 });
    return out;
  }

  function sectionAt(idx) {
    for (var i = 0; i < state.sections.length; i++) {
      if (idx >= state.sections[i].from && idx <= state.sections[i].to) return i;
    }
    return state.sections.length - 1;
  }

  /* ---------------- لوحة المفاتيح ---------------- */
  function renderKeyboard() {
    var notes = state.notes;
    el.keys.innerHTML = "";
    el.keys.style.setProperty("--white-count", "7");
    state.keyMap = {};
    if (!notes.length) return;

    var min = Infinity, max = -Infinity;
    for (var i = 0; i < notes.length; i++) {
      if (notes[i][0] < min) min = notes[i][0];
      if (notes[i][0] > max) max = notes[i][0];
    }
    var from = Math.floor(min / 12) * 12;
    var to = Math.floor(max / 12) * 12 + 11;

    var whiteCount = 0;
    for (var p = from; p <= to; p++) if (isWhite(p)) whiteCount++;
    el.keys.style.setProperty("--white-count", String(whiteCount));

    var frag = document.createDocumentFragment();
    var whiteIndex = -1;
    var order = [];
    for (var q = from; q <= to; q++) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pn-key " + (isWhite(q) ? "is-white" : "is-black");
      btn.setAttribute("data-note", String(q));
      btn.setAttribute("data-name", noteName(q));
      btn.setAttribute("aria-label", noteName(q) + " — " + noteAr(q));
      var name = document.createElement("span");
      name.className = "pn-key__name";
      name.textContent = noteName(q);
      var ar = document.createElement("span");
      ar.className = "pn-key__ar";
      ar.textContent = noteAr(q);
      btn.appendChild(name);
      btn.appendChild(ar);
      if (isWhite(q)) {
        whiteIndex++;
      } else {
        btn.style.left = ((whiteIndex + 1) * 100 / whiteCount) + "%";
      }
      frag.appendChild(btn);
      order.push(q);
    }
    el.keys.appendChild(frag);

    for (var k = 0; k < order.length && k < KEY_CODES.length; k++) {
      state.keyMap[KEY_CODES[k]] = order[k];
    }
  }

  function keyEl(pitch) {
    return el.keys.querySelector('[data-note="' + pitch + '"]');
  }

  function clearKeyMarks() {
    var marked = el.keys.querySelectorAll(".is-next, .is-wrong");
    for (var i = 0; i < marked.length; i++) {
      marked[i].classList.remove("is-next", "is-wrong");
    }
  }

  function markNext() {
    clearKeyMarks();
    var note = state.notes[state.idx];
    if (!note) return;
    var node = keyEl(note[0]);
    if (node) {
      node.classList.add("is-next");
      keepInView(node);
    }
  }

  function keepInView(node) {
    var wrap = el.keys.parentNode;
    if (!wrap || !wrap.clientWidth) return;
    var left = node.offsetLeft;
    var width = node.offsetWidth;
    var view = wrap.clientWidth;
    if (left < wrap.scrollLeft + 8 || left + width > wrap.scrollLeft + view - 8) {
      wrap.scrollLeft = Math.max(0, left - view / 2 + width / 2);
    }
  }

  function flashWrong(pitch) {
    var node = keyEl(pitch);
    if (!node) return;
    node.classList.add("is-wrong");
    setTimeout(function () { node.classList.remove("is-wrong"); }, 360);
  }

  /* ---------------- واجهة الحالة ---------------- */
  function setStatus(text, tone) {
    el.status.textContent = text || "";
    el.status.classList.remove("is-good", "is-bad");
    if (tone === "good") el.status.classList.add("is-good");
    if (tone === "bad") el.status.classList.add("is-bad");
  }

  function paint() {
    var total = state.notes.length;
    var done = Math.min(state.idx, total);
    el.count.textContent = total ? toArabic(done) + " / " + toArabic(total) : "";
    el.progress.style.width = total ? (done * 100 / total) + "%" : "0%";

    var note = state.notes[state.idx];
    if (note) {
      el.next.classList.remove("is-empty");
      el.nextName.textContent = noteName(note[0]);
      el.nextAr.textContent = noteAr(note[0]);
    } else if (total) {
      el.next.classList.add("is-empty");
      el.nextName.textContent = "خلص";
      el.nextAr.textContent = "";
    } else {
      el.next.classList.add("is-empty");
      el.nextName.textContent = "—";
      el.nextAr.textContent = "";
    }

    var s = state.sections.length ? sectionAt(state.idx) : -1;
    el.sectionLabel.textContent = s >= 0
      ? "المقطع " + toArabic(s + 1) + " من " + toArabic(state.sections.length)
      : "—";
    el.btnPrevSection.disabled = !(s > 0);
    el.btnNextSection.disabled = !(s >= 0 && s < state.sections.length - 1);
  }

  function toArabic(n) {
    return String(n).replace(/\d/g, function (d) { return "٠١٢٣٤٥٦٧٨٩"[Number(d)]; });
  }

  /* ---------------- التشغيل ---------------- */
  function stopListening() {
    for (var i = 0; i < state.timers.length; i++) clearTimeout(state.timers[i]);
    state.timers = [];
    if (state.listening) {
      state.listening = false;
      el.btnListen.textContent = "اسمع اللحن";
    }
  }

  function startWait() {
    if (!state.notes.length) { setStatus("اختار أغنية الأول.", "bad"); return; }
    stopListening();
    if (state.idx >= state.notes.length) state.idx = 0;
    state.running = true;
    paint();
    markNext();
    setStatus("المفتاح المضيء هو اللي بعده. دوس عليه، والصفحة هتستنى.", "good");
  }

  function restart() {
    stopListening();
    state.idx = 0;
    state.running = false;
    var done = el.keys.querySelectorAll(".is-done");
    for (var i = 0; i < done.length; i++) done[i].classList.remove("is-done");
    paint();
    markNext();
    setStatus("من الأول. دوس على المفتاح المضيء.", "good");
  }

  function hit(pitch, fromUser) {
    var note = state.notes[state.idx];
    if (!note) return;
    if (pitch !== note[0]) {
      if (fromUser) {
        flashWrong(pitch);
        setStatus("المطلوب " + noteName(note[0]) + " (" + noteAr(note[0]) + "). جرّب تاني.", "bad");
      }
      return;
    }
    var beatMs = 60000 / ((state.song && state.song.bpm ? state.song.bpm : 100) * state.speed);
    playNote(pitch, Math.max(0.3, note[1] * beatMs / 1000 * 0.9));
    var node = keyEl(pitch);
    if (node) node.classList.add("is-done");
    state.idx++;
    paint();
    if (state.idx >= state.notes.length) {
      state.running = false;
      clearKeyMarks();
      setStatus("خلص اللحن كله. تقدر تعيده من الأول أو تختار مقطع.", "good");
      return;
    }
    markNext();
    if (state.running) setStatus("تمام. اللي بعده مضيء.", "good");
  }

  function listen() {
    if (!state.notes.length) { setStatus("اختار أغنية الأول.", "bad"); return; }
    if (state.listening) { stopListening(); setStatus("وقفت الصوت."); return; }
    stopListening();
    var start = state.idx >= state.notes.length ? 0 : state.idx;
    var limit = Math.min(state.notes.length, start + 240);
    var beatMs = 60000 / ((state.song && state.song.bpm ? state.song.bpm : 100) * state.speed);
    var at = 0;
    for (var i = start; i < limit; i++) {
      (function (index, delay) {
        state.timers.push(setTimeout(function () {
          var note = state.notes[index];
          clearKeyMarks();
          var node = keyEl(note[0]);
          if (node) node.classList.add("is-next");
          playNote(note[0], Math.max(0.25, note[1] * beatMs / 1000 * 0.85));
          el.nextName.textContent = noteName(note[0]);
          el.nextAr.textContent = noteAr(note[0]);
          el.count.textContent = toArabic(index + 1) + " / " + toArabic(state.notes.length);
          el.progress.style.width = ((index + 1) * 100 / state.notes.length) + "%";
        }, delay));
      })(i, at);
      at += state.notes[i][1] * beatMs;
    }
    state.listening = true;
    el.btnListen.textContent = "وقف الصوت";
    setStatus("اللحن شغال. عشان تعزف بنفسك دوس «ابدأ».", "good");
    state.timers.push(setTimeout(function () {
      state.listening = false;
      el.btnListen.textContent = "اسمع اللحن";
    }, at + 60));
  }

  function jumpSection(delta) {
    if (!state.sections.length) return;
    var s = sectionAt(state.idx) + delta;
    if (s < 0 || s >= state.sections.length) return;
    stopListening();
    var done = el.keys.querySelectorAll(".is-done");
    for (var i = 0; i < done.length; i++) done[i].classList.remove("is-done");
    state.idx = state.sections[s].from;
    paint();
    markNext();
    setStatus("بدأنا " + el.sectionLabel.textContent + ".", "good");
  }

  function repeatSection() {
    if (!state.sections.length) return;
    stopListening();
    var s = sectionAt(state.idx);
    var done = el.keys.querySelectorAll(".is-done");
    for (var i = 0; i < done.length; i++) done[i].classList.remove("is-done");
    state.idx = state.sections[s].from;
    paint();
    markNext();
    setStatus("هنعيد " + el.sectionLabel.textContent + " من أوله.", "good");
  }

  /* ---------------- اختيار الأغنية ---------------- */
  function selectSong(song) {
    stopListening();
    state.song = song;
    state.notes = song.notes.slice();
    state.idx = 0;
    state.running = false;
    state.sections = sectionsOf(state.notes, 8);
    el.songMeta.textContent = song.title + " — " + song.by + " · " + song.part +
      " · " + toArabic(song.bpm) + " نبضة في الدقيقة";
    renderKeyboard();
    paint();
    clearKeyMarks();
    markNext();
    var cards = el.songList.querySelectorAll(".pn-song");
    for (var i = 0; i < cards.length; i++) {
      cards[i].setAttribute("aria-pressed", cards[i].getAttribute("data-song") === song.id ? "true" : "false");
    }
    try { localStorage.setItem("cq_piano_song", song.id); } catch (e) {}
    setStatus("جاهز. دوس «ابدأ» والصفحة هتنوّر المفتاح الأول.", "good");
  }

  function renderSongs() {
    var songs = (window.CQ_PIANO_SONGS || []).slice();
    state.songs = songs;
    el.songList.innerHTML = "";
    if (!songs.length) {
      var empty = document.createElement("p");
      empty.className = "pn-hint";
      empty.textContent = "مفيش أغاني مرفوعة دلوقتي. افتح ملف MIDI من تحت.";
      el.songList.appendChild(empty);
      return;
    }
    songs.forEach(function (song) {
      var card = document.createElement("button");
      card.type = "button";
      card.className = "pn-song";
      card.setAttribute("data-song", song.id);
      card.setAttribute("aria-pressed", "false");

      var title = document.createElement("span");
      title.className = "pn-song__title";
      title.textContent = song.title;
      var by = document.createElement("span");
      by.className = "pn-song__by";
      by.textContent = song.by;
      var part = document.createElement("span");
      part.className = "pn-song__part";
      part.textContent = song.part + " · " + song.notes.length + " نغمة";
      var src = document.createElement("span");
      src.className = "pn-song__src";
      src.textContent = "المصدر: " + song.sourceLabel;
      var rights = document.createElement("span");
      rights.className = "pn-song__rights";
      rights.textContent = "الحقوق: " + song.rights;

      card.appendChild(title);
      card.appendChild(by);
      card.appendChild(part);
      card.appendChild(src);
      card.appendChild(rights);
      card.addEventListener("click", function () { selectSong(song); });
      el.songList.appendChild(card);
    });
  }

  /* ---------------- ملفات MIDI ---------------- */
  function readU32(view, at) { return view.getUint32(at); }
  function readU16(view, at) { return view.getUint16(at); }

  function readTrack(view, start, end) {
    var pos = start;
    var tick = 0;
    var running = null;
    var open = {};
    var notes = [];
    var name = "";
    var tempo = null;

    function varLen() {
      var value = 0;
      var byte;
      do {
        byte = view.getUint8(pos++);
        value = (value << 7) | (byte & 0x7f);
      } while (byte & 0x80);
      return value;
    }

    while (pos < end) {
      tick += varLen();
      var status = view.getUint8(pos);
      if (status === 0xff) {
        pos++;
        var type = view.getUint8(pos++);
        var len = varLen();
        if (type === 0x03 && !name) {
          var bytes = [];
          for (var i = 0; i < len; i++) bytes.push(view.getUint8(pos + i));
          try { name = decodeURIComponent(escape(String.fromCharCode.apply(null, bytes))); } catch (e) { name = ""; }
        }
        if (type === 0x51 && tempo === null && len === 3) {
          tempo = (view.getUint8(pos) << 16) | (view.getUint8(pos + 1) << 8) | view.getUint8(pos + 2);
        }
        if (type === 0x2f) break;
        pos += len;
        continue;
      }
      if (status === 0xf0 || status === 0xf7) {
        pos++;
        var skip = varLen();
        pos += skip;
        continue;
      }
      if (status & 0x80) { running = status; pos++; } else { status = running; }
      if (status === null || status === undefined) break;
      var hi = status & 0xf0;
      var need = (hi === 0x80 || hi === 0x90 || hi === 0xa0 || hi === 0xb0 || hi === 0xe0) ? 2 : 1;
      var d1 = view.getUint8(pos);
      var d2 = need === 2 ? view.getUint8(pos + 1) : 0;
      pos += need;
      if (hi === 0x90 && d2 > 0) {
        if (!open[d1]) open[d1] = [];
        open[d1].push(tick);
      } else if (hi === 0x80 || (hi === 0x90 && d2 === 0)) {
        if (open[d1] && open[d1].length) {
          notes.push({ at: open[d1].shift(), end: tick, pitch: d1 });
        }
      }
    }
    notes.sort(function (a, b) { return a.at - b.at; });
    return { name: name, notes: notes, tempo: tempo };
  }

  function parseMidi(buffer) {
    var view = new DataView(buffer);
    var magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
    if (magic !== "MThd") throw new Error("الملف مش ملف MIDI.");
    var headerLen = readU32(view, 4);
    var division = readU16(view, 12);
    if (division & 0x8000) throw new Error("الملف مقسوم بعدّاد وقت، مش بضربات. جرّب ملف تاني.");
    var pos = 8 + headerLen;
    var tracks = [];
    while (pos + 8 <= view.byteLength) {
      var id = String.fromCharCode(view.getUint8(pos), view.getUint8(pos + 1), view.getUint8(pos + 2), view.getUint8(pos + 3));
      var len = readU32(view, pos + 4);
      if (id === "MTrk") tracks.push(readTrack(view, pos + 8, Math.min(view.byteLength, pos + 8 + len)));
      pos += 8 + len;
    }
    if (!tracks.length) throw new Error("مفيش مسارات نغمات في الملف.");
    return { division: division, tracks: tracks };
  }

  function sequenceFromTrack(track, division) {
    var tempo = track.tempo || 500000;
    var bpm = Math.round(60000000 / tempo);
    var byOnset = {};
    track.notes.forEach(function (n) {
      if (!byOnset[n.at] || n.pitch > byOnset[n.at].pitch) byOnset[n.at] = n;
    });
    var onsets = Object.keys(byOnset).map(Number).sort(function (a, b) { return a - b; });
    var seq = [];
    for (var i = 0; i < onsets.length; i++) {
      var note = byOnset[onsets[i]];
      var next = i + 1 < onsets.length ? onsets[i + 1] : note.end;
      var beats = (next - onsets[i]) / division;
      var q = Math.max(0.25, Math.round(beats * 4) / 4);
      seq.push([note.pitch, q]);
    }
    var merged = [];
    seq.forEach(function (pair) {
      if (merged.length && merged[merged.length - 1][0] === pair[0]) {
        merged[merged.length - 1][1] = Math.round((merged[merged.length - 1][1] + pair[1]) * 100) / 100;
      } else {
        merged.push(pair.slice());
      }
    });
    return { notes: merged, bpm: bpm };
  }

  function loadMidiTrack(index) {
    var parsed = state.midiTracks;
    if (!parsed) return;
    var track = parsed.tracks[index];
    if (!track) return;
    var built = sequenceFromTrack(track, parsed.division);
    if (!built.notes.length) {
      el.midiStatus.textContent = "المسار ده مفيهوش نغمات.";
      return;
    }
    var capped = built.notes.slice(0, 600);
    selectSong({
      id: "midi-" + index,
      title: state.midiFileName || "ملف MIDI",
      by: "من جهازك",
      part: track.name ? "مسار: " + track.name : "المسار " + toArabic(index + 1),
      bpm: built.bpm,
      notes: capped
    });
    el.midiStatus.textContent = capped.length < built.notes.length
      ? "حمّلت أول " + toArabic(capped.length) + " نغمة من المسار ده."
      : "حمّلت " + toArabic(capped.length) + " نغمة من الملف. الملف ما اترفعش لأي مكان.";
  }

  function onFile(event) {
    var file = event.target.files && event.target.files[0];
    if (!file) return;
    el.midiStatus.textContent = "بقرا الملف…";
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var parsed = parseMidi(reader.result);
        state.midiTracks = parsed;
        state.midiFileName = file.name.replace(/\.(mid|midi)$/i, "");
        var usable = parsed.tracks
          .map(function (track, index) { return { track: track, index: index }; })
          .filter(function (item) { return item.track.notes.length >= 4; });
        if (!usable.length) {
          el.midiStatus.textContent = "مفيش مسار فيه نغمات كفاية في الملف ده.";
          return;
        }
        el.trackSelect.innerHTML = "";
        usable.forEach(function (item) {
          var option = document.createElement("option");
          option.value = String(item.index);
          option.textContent = (item.track.name || "المسار " + toArabic(item.index + 1)) +
            " — " + toArabic(item.track.notes.length) + " نغمة";
          el.trackSelect.appendChild(option);
        });
        el.trackRow.hidden = usable.length < 2;
        loadMidiTrack(usable[0].index);
      } catch (error) {
        state.midiTracks = null;
        el.midiStatus.textContent = "تعذّر فتح الملف: " + (error && error.message ? error.message : "ملف غير معروف");
      }
    };
    reader.onerror = function () { el.midiStatus.textContent = "تعذّر فتح الملف."; };
    reader.readAsArrayBuffer(file);
  }

  /* ---------------- التشغيل ---------------- */
  function wire() {
    el.btnStart.addEventListener("click", startWait);
    el.btnListen.addEventListener("click", listen);
    el.btnAgain.addEventListener("click", repeatSection);
    el.btnRestart.addEventListener("click", restart);
    el.btnPrevSection.addEventListener("click", function () { jumpSection(-1); });
    el.btnNextSection.addEventListener("click", function () { jumpSection(1); });

    el.keys.addEventListener("click", function (event) {
      var key = event.target.closest ? event.target.closest(".pn-key") : null;
      if (!key) return;
      hit(Number(key.getAttribute("data-note")), true);
    });

    document.addEventListener("keydown", function (event) {
      var tag = (event.target && event.target.tagName) || "";
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      var pitch = state.keyMap[event.code];
      if (pitch === undefined) return;
      event.preventDefault();
      hit(pitch, true);
    });

    var chips = document.querySelectorAll(".pn-chip[data-speed]");
    for (var i = 0; i < chips.length; i++) {
      chips[i].addEventListener("click", function (event) {
        var value = Number(event.currentTarget.getAttribute("data-speed"));
        state.speed = value;
        for (var k = 0; k < chips.length; k++) {
          chips[k].setAttribute("aria-pressed", Number(chips[k].getAttribute("data-speed")) === value ? "true" : "false");
        }
        try { localStorage.setItem("cq_piano_speed", String(value)); } catch (e) {}
        setStatus("السرعة بقت " + event.currentTarget.textContent.trim() + ".", "good");
      });
    }

    el.midiFile.addEventListener("change", onFile);
    el.trackSelect.addEventListener("change", function () {
      loadMidiTrack(Number(el.trackSelect.value));
    });
  }

  function init() {
    el.songList = document.getElementById("songList");
    el.songMeta = document.getElementById("songMeta");
    el.count = document.getElementById("noteCount");
    el.next = document.getElementById("nextCard");
    el.nextName = document.getElementById("nextName");
    el.nextAr = document.getElementById("nextAr");
    el.keys = document.getElementById("pianoKeys");
    el.btnStart = document.getElementById("btnStart");
    el.btnListen = document.getElementById("btnListen");
    el.btnAgain = document.getElementById("btnAgain");
    el.btnRestart = document.getElementById("btnRestart");
    el.btnPrevSection = document.getElementById("btnPrevSection");
    el.btnNextSection = document.getElementById("btnNextSection");
    el.sectionLabel = document.getElementById("sectionLabel");
    el.progress = document.getElementById("progressBar");
    el.status = document.getElementById("status");
    el.midiFile = document.getElementById("midiFile");
    el.trackSelect = document.getElementById("trackSelect");
    el.trackRow = document.getElementById("trackRow");
    el.midiStatus = document.getElementById("midiStatus");
    if (!el.keys) return;

    state.speed = 1;
    try {
      var savedSpeed = Number(localStorage.getItem("cq_piano_speed"));
      if (savedSpeed === 0.5 || savedSpeed === 0.75 || savedSpeed === 1) state.speed = savedSpeed;
    } catch (e) {}
    var chips = document.querySelectorAll(".pn-chip[data-speed]");
    for (var i = 0; i < chips.length; i++) {
      chips[i].setAttribute("aria-pressed", Number(chips[i].getAttribute("data-speed")) === state.speed ? "true" : "false");
    }

    renderSongs();
    wire();
    paint();

    var saved = null;
    try { saved = localStorage.getItem("cq_piano_song"); } catch (e) {}
    var pick = state.songs.filter(function (song) { return song.id === saved; })[0] || state.songs[0];
    if (pick) selectSong(pick);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
