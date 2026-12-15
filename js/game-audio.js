(() => {
  "use strict";
  if (window.CodeQuestAudio) return;
  const SOUND_KEY = "cq_sound";
  const MUSIC_KEY = "cq_music";
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  const SCRIPT_URL = document.currentScript?.src || new URL("js/game-audio.js", location.href).href;
  let context = null, soundEnabled = false, musicEnabled = false, musicTimer = null;
  let soundVolume = 0.7;
  let musicVolume = 0.55;
  // Bus trims: the loops are normalised to the same loudness, so one trim keeps music under speech.
  const MUSIC_TRIM = 1.07;
  const SOUND_TRIM = 1.6;
  const DUCK_FACTOR = 0.32;
  let duckFactor = 1;
  function musicGain() { return musicVolume * MUSIC_TRIM * duckFactor; }
  try {
    const rawSoundVolume = localStorage.getItem("cq_sound_volume");
    const rawMusicVolume = localStorage.getItem("cq_music_volume");
    if (rawSoundVolume !== null) {
      const savedSoundVolume = Number(rawSoundVolume);
      if (Number.isFinite(savedSoundVolume)) soundVolume = Math.min(1, Math.max(0, savedSoundVolume));
    }
    if (rawMusicVolume !== null) {
      const savedMusicVolume = Number(rawMusicVolume);
      if (Number.isFinite(savedMusicVolume)) musicVolume = Math.min(1, Math.max(0, savedMusicVolume));
    }
  } catch {}
  const read = key => { try { return localStorage.getItem(key) === "on"; } catch { return false; } };
  const save = (key, value) => { try { localStorage.setItem(key, value ? "on" : "off"); } catch {} };
  let masterBus = null, musicBus = null, soundBus = null, delayNode = null;
  let delayFeedback = null, delayWet = null, compressor = null, noiseBuffer = null;
  let musicGeneration = 0;
  let orbitBuffer = null, orbitLoading = null, orbitSource = null;
  const retiringMusic = new Set();
  const ORBIT_URL = new URL("../assets/audio/orbit-loop.ogg", SCRIPT_URL).href;
  // Each place has its own original loop (all in the Orbit sound family). Pages are separate documents, so the track for the
  // current page loads on its own and fades in; Orbit stays the fallback for any other page or if a file cannot load.
  // Where music is allowed. The public entry pages stay silent, so a remembered "on" setting never starts a track
  // for someone browsing the marketing side of the site. Graded screens stay quiet too: music has no place in a quiz.
  const PUBLIC_PAGES = /^(index|resources|projects-showcase|competitions|academy-hub|academy-community|academy-registration|academy-admin|instructor-portal|contact|privacy|terms|cookies|login|signup|placement|v|404|google[0-9a-f]+)$/;
  const SILENT_PAGES = /^(python-exam|exam|quiz|final-exam|lesson-test)$/;
  const AREA_PAGES = {
    lesson: /^(course-path|python-lesson|java-lessons|lecture|lang-intro|learning|levels|python-chapters|java-chapters|python-welcome|python-projects|playground|languages|projects|studio|pilot)$/,
    games: /^(games|game-[a-z-]+)$/,
    shop: /^(shop|store)$/
  };
  function pagePlace() {
    const path = location.pathname.replace(/\/+$/, "");
    const name = (path.split("/").pop() || "index").replace(/\.html?$/i, "") || "index";
    if (path.includes("/articles/")) return { name, music: false };
    if (path.includes("/learning-studio/")) {
      if (/^(certificate|verify)$/.test(name)) return { name, music: false };
      return { name, music: !SILENT_PAGES.test(name) };
    }
    if (PUBLIC_PAGES.test(name) || SILENT_PAGES.test(name)) return { name, music: false };
    return { name, music: true };
  }
  const PLACE = pagePlace();
  const MUSIC_ALLOWED = PLACE.music;
  function musicArea() {
    if (!MUSIC_ALLOWED) return null;
    for (const [area, rx] of Object.entries(AREA_PAGES)) if (rx.test(PLACE.name)) return area;
    return "home";
  }
  const AREA = musicArea();
  const AREA_URL = AREA ? new URL(`../assets/audio/area-${AREA}.ogg`, SCRIPT_URL).href : ORBIT_URL;
  async function fetchTrack(ctx, url) {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Music unavailable");
    return ctx.decodeAudioData(await response.arrayBuffer());
  }
  async function loadOrbit(ctx) {
    if (orbitBuffer) return orbitBuffer;
    if (!orbitLoading) orbitLoading = fetchTrack(ctx, AREA_URL)
      .catch(error => { if (AREA_URL === ORBIT_URL) throw error; return fetchTrack(ctx, ORBIT_URL); })
      .then(buffer => (orbitBuffer = buffer)).catch(error => { orbitLoading = null; throw error; });
    return orbitLoading;
  }
  // Music position is remembered across page loads so the same track continues instead of restarting.
  const RESUME_KEY = "cq_music_pos";
  const RESUME_MAX_GAP_MS = 20000;
  let playStartedAt = 0, playOffset = 0, playDuration = 0, positionTimer = null;
  function currentPosition() {
    if (!context || !orbitSource || !playDuration) return null;
    return (playOffset + (context.currentTime - playStartedAt)) % playDuration;
  }
  function savePosition() {
    const position = currentPosition();
    if (position === null || document.hidden && context?.state !== "running") return;
    try { localStorage.setItem(RESUME_KEY, JSON.stringify({ url: AREA_URL, pos: position, at: Date.now() })); } catch {}
  }
  function readResume(duration) {
    try {
      const saved = JSON.parse(localStorage.getItem(RESUME_KEY) || "null");
      if (!saved || saved.url !== AREA_URL || !Number.isFinite(saved.pos) || !Number.isFinite(saved.at)) return null;
      const gap = Date.now() - saved.at;
      if (gap < 0 || gap > RESUME_MAX_GAP_MS) return null;
      return { offset: (saved.pos + gap / 1000) % duration };
    } catch { return null; }
  }
  function startPositionSaver() {
    if (positionTimer) clearInterval(positionTimer);
    positionTimer = setInterval(savePosition, 500);
    savePosition();
  }
  window.addEventListener("pagehide", savePosition);
  const musicSources = new Set();
  function trackSource(source, nodes, channel) {
    if (channel !== "sound") musicSources.add(source);
    source.onended = () => { musicSources.delete(source); for (const node of [source, ...nodes]) node.disconnect(); };
  }
  function clearMusicSources() {
    for (const source of musicSources) { try { source.stop(); } catch {} }
    musicSources.clear();
  }
  function getContext() {
    if (!AudioContextClass) return null;
    if (!context) {
      context = new AudioContextClass();
      masterBus = context.createGain();
      masterBus.gain.value = 0.85;
      musicBus = context.createGain();
      musicBus.gain.value = musicEnabled ? musicGain() : 0;
      soundBus = context.createGain();
      soundBus.gain.value = soundEnabled ? soundVolume * SOUND_TRIM : 0;
      compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 16;
      compressor.ratio.value = 3;
      compressor.attack.value = 0.012;
      compressor.release.value = 0.22;
      delayNode = context.createDelay(0.6);
      delayNode.delayTime.value = 0.29;
      delayFeedback = context.createGain();
      delayFeedback.gain.value = 0.16;
      delayWet = context.createGain();
      delayWet.gain.value = 0.13;
      musicBus.connect(masterBus);
      // Orbit is rendered with its own stereo ambience; no second delay send.
      delayNode.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayNode.connect(delayWet);
      delayWet.connect(masterBus);
      soundBus.connect(masterBus);
      masterBus.connect(compressor);
      compressor.connect(context.destination);
    }
    return context;
  }
  function note(frequency, duration, volume, offset = 0, type = "sine", channel = "music") {
    const ctx = getContext();
    if (!ctx || ctx.state !== "running") return;
    const start = ctx.currentTime + offset, oscillator = ctx.createOscillator(), gain = ctx.createGain(), filter = ctx.createBiquadFilter();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(3200, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), start + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(filter); filter.connect(gain);
    gain.connect(channel === "sound" ? soundBus : musicBus);
    trackSource(oscillator, [filter, gain], channel);
    oscillator.start(start); oscillator.stop(start + duration + 0.03);
  }
  function play(name = "tap") {
    if (!soundEnabled) return;
    const ctx = getContext();
    if (!ctx || ctx.state !== "running") return;
    const patterns = {
      tap: [[620, .045, .05]],
      correct: [[523.25, .11, .07], [659.25, .13, .08], [783.99, .19, .07]],
      wrong: [[246.94, .12, .06], [196, .17, .05]],
      reward: [[523.25, .12, .085], [659.25, .12, .09], [783.99, .15, .09], [1046.5, .28, .095], [1318.5, .34, .07]]
    };
    (patterns[name] || patterns.tap).forEach((item, index) => note(item[0], item[1], item[2], index * .085, "sine", "sound"));
  }
  // Original CodeQuest soundtrack: a gentle, uplifting 92 BPM game-world theme.
  // Four-bar harmonic loop, warm pads, a soft bass pulse, glassy plucks and restrained percussion.
  const MUSIC_BPM = 92;
  const STEP_SECONDS = 60 / MUSIC_BPM / 4;
  const STEPS_PER_BAR = 16;
  const BAR_SECONDS = STEP_SECONDS * STEPS_PER_BAR;
  const PROGRESSION = [
    { root: 130.81, chord: [130.81, 164.81, 196.00, 246.94], melody: [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 783.99, 1046.50] },
    { root: 110.00, chord: [110.00, 130.81, 164.81, 196.00], melody: [523.25, 659.25, 880.00, 783.99, 659.25, 587.33, 659.25, 523.25] },
    { root: 87.31, chord: [87.31, 110.00, 130.81, 164.81], melody: [523.25, 698.46, 880.00, 783.99, 698.46, 659.25, 587.33, 523.25] },
    { root: 98.00, chord: [98.00, 123.47, 146.83, 196.00], melody: [587.33, 783.99, 987.77, 880.00, 783.99, 698.46, 659.25, 587.33] }
  ];
  let musicStep = 0;
  let nextMusicStepTime = 0;

  function makeNoiseBuffer() {
    const ctx = getContext();
    if (!ctx) return null;
    if (!noiseBuffer) {
      noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * 0.7;
    }
    return noiseBuffer;
  }

  function scheduleVoice(frequency, duration, volume, when, options = {}) {
    const ctx = getContext();
    if (!ctx || ctx.state !== "running") return;
    const oscillator = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const envelope = ctx.createGain();
    const startFrequency = Math.max(20, frequency);
    oscillator.type = options.type || "triangle";
    oscillator.frequency.setValueAtTime(startFrequency, when);
    if (options.endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, options.endFrequency), when + duration);
    }
    oscillator.detune.setValueAtTime(options.detune || 0, when);
    filter.type = options.filterType || "lowpass";
    filter.frequency.setValueAtTime(options.cutoff || 2600, when);
    filter.Q.value = options.q || 0.55;
    const attack = Math.min(options.attack || 0.035, duration * 0.35);
    const releaseStart = Math.max(when + attack + 0.01, when + duration * (options.sustain || 0.72));
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), when + attack);
    envelope.gain.setValueAtTime(Math.max(0.0002, volume * (options.hold || 0.72)), releaseStart);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    oscillator.connect(filter);
    filter.connect(envelope);
    envelope.connect(options.channel === "sound" ? soundBus : musicBus);
    trackSource(oscillator, [filter, envelope], options.channel);
    oscillator.start(when);
    oscillator.stop(when + duration + 0.025);
  }

  function scheduleNoise(when, duration, volume, cutoff = 6500) {
    const ctx = getContext();
    const buffer = makeNoiseBuffer();
    if (!ctx || !buffer || ctx.state !== "running") return;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const envelope = ctx.createGain();
    source.buffer = buffer;
    filter.type = "highpass";
    filter.frequency.setValueAtTime(cutoff, when);
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, volume), when + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(musicBus);
    trackSource(source, [filter, envelope]);
    source.start(when);
    source.stop(when + duration + 0.02);
  }

  function scheduleMusicStep(step, when) {
    const stepInLoop = step % 64;
    const bar = Math.floor(stepInLoop / STEPS_PER_BAR);
    const beatStep = stepInLoop % STEPS_PER_BAR;
    const harmony = PROGRESSION[bar];
    const beat = beatStep % 4 === 0;

    if (beatStep === 0) {
      harmony.chord.forEach((frequency, index) => {
        scheduleVoice(frequency, BAR_SECONDS * 0.94, 0.012, when + index * 0.018, {
          type: "triangle", cutoff: 1500 + index * 220, attack: 0.32, sustain: 0.84, hold: 0.58
        });
        if (index === 0 || index === 2) {
          scheduleVoice(frequency * 2, BAR_SECONDS * 0.78, 0.0038, when + 0.05, {
            type: "sine", cutoff: 2100, attack: 0.4, sustain: 0.8, hold: 0.5
          });
        }
      });
    }

    if (beatStep === 0 || beatStep === 8) {
      scheduleVoice(harmony.root * 0.5, 0.42, 0.032, when, {
        type: "sine", endFrequency: harmony.root * 0.46, cutoff: 420, attack: 0.018, sustain: 0.3, hold: 0.3
      });
      // Soft low-frequency kick, with no sharp transient.
      scheduleVoice(92, 0.2, 0.042, when, {
        type: "sine", endFrequency: 48, cutoff: 180, attack: 0.006, sustain: 0.14, hold: 0.2
      });
    }

    if (beatStep === 4 || beatStep === 12) {
      scheduleNoise(when, 0.105, 0.009, 1800);
      scheduleVoice(185, 0.12, 0.009, when, {
        type: "triangle", endFrequency: 130, cutoff: 600, attack: 0.004, sustain: 0.18, hold: 0.2
      });
    }

    if (beatStep % 4 === 2) scheduleNoise(when, 0.035, 0.0035, 7200);
    if (beatStep % 4 === 0 && beatStep !== 0) scheduleNoise(when, 0.028, 0.0025, 8200);

    if (beatStep % 2 === 0) {
      const melodyIndex = beatStep / 2;
      scheduleVoice(harmony.melody[melodyIndex], 0.34, 0.014, when + 0.018, {
        type: "sine", cutoff: 4200, attack: 0.012, sustain: 0.34, hold: 0.34
      });
      if (melodyIndex === 3 || melodyIndex === 7) {
        scheduleVoice(harmony.melody[melodyIndex] * 2, 0.22, 0.0035, when + 0.035, {
          type: "sine", cutoff: 5200, attack: 0.01, sustain: 0.25, hold: 0.25
        });
      }
    }
  }

  function scheduleMusic() {
    const ctx = getContext();
    if (!ctx || !musicEnabled || document.hidden || ctx.state !== "running") return;
    // Recover from a throttled timer without scheduling a burst of old notes.
    if (nextMusicStepTime < ctx.currentTime - STEP_SECONDS) nextMusicStepTime = ctx.currentTime + 0.025;
    const horizon = ctx.currentTime + 0.22;
    while (nextMusicStepTime < horizon) {
      scheduleMusicStep(musicStep, nextMusicStepTime);
      nextMusicStepTime += STEP_SECONDS;
      musicStep = (musicStep + 1) % 64;
    }
  }

  async function startMusic() {
    if (!MUSIC_ALLOWED) return;
    // The stored switch is the only authority: music never plays while it reads off.
    if (!read(MUSIC_KEY)) { stopMusic(); return; }
    const ctx = getContext();
    if (!ctx) return;
    musicEnabled = true;
    const generation = ++musicGeneration;
    try {
      // Fetch and decode the track first (works while the context is still suspended), then wait for the browser to allow sound.
      const bufferPromise = loadOrbit(ctx);
      await ctx.resume();
      const buffer = await bufferPromise;
      if (generation !== musicGeneration || !musicEnabled || document.hidden) return;
      if (orbitSource) { setVolumes({}); return; }
      clearMusicSources();
      for (const old of retiringMusic) { try { old.stop(); } catch {} }
      retiringMusic.clear();
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(musicBus);
      orbitSource = source;
      source.onended = () => { retiringMusic.delete(source); source.disconnect(); if (orbitSource === source) orbitSource = null; };
      const now = ctx.currentTime;
      // Same track as the page we just left, left a moment ago: continue from where it was, with only a very short fade.
      const resume = readResume(buffer.duration);
      const offset = resume ? resume.offset : 0;
      musicBus.gain.cancelScheduledValues(now);
      musicBus.gain.setValueAtTime(0, now);
      musicBus.gain.linearRampToValueAtTime(musicGain(), now + (resume ? 0.12 : 0.8));
      source.start(now, offset);
      playStartedAt = now; playOffset = offset; playDuration = buffer.duration;
      startPositionSaver();
      syncDock();
    } catch (error) {
      // Keep the stored preference and controls usable if an asset cannot load.
      console.warn("CodeQuest music could not start:", error);
    }
  }

  function stopMusic() {
    musicEnabled = false;
    ++musicGeneration;
    save(MUSIC_KEY, false);
    if (positionTimer) clearInterval(positionTimer);
    positionTimer = null;
    try { localStorage.removeItem(RESUME_KEY); } catch {}
    if (musicTimer) clearInterval(musicTimer);
    musicTimer = null;
    if (orbitSource) {
      const source = orbitSource;
      retiringMusic.add(source);
      orbitSource = null;
      try { source.stop(context.currentTime + 0.46); } catch {}
    }
    if (musicBus && context?.state === "running") {
      const now = context.currentTime;
      musicBus.gain.cancelScheduledValues(now);
      musicBus.gain.setValueAtTime(musicBus.gain.value, now);
      musicBus.gain.linearRampToValueAtTime(0, now + 0.45);
    }
    syncDock();
    notifyAudioChanged();
  }

  function setGemBalance(value) {
    if (!Number.isFinite(Number(value))) return;
    const amount = String(Math.max(0, Math.floor(Number(value))));
    const settingsBalance = document.getElementById("cqSettingsGemBalance");
    if (settingsBalance) settingsBalance.textContent = amount;
  }
  function setVolumes(next = {}) {
    if (Number.isFinite(Number(next.sound))) {
      soundVolume = Math.min(1, Math.max(0, Number(next.sound)));
      try { localStorage.setItem("cq_sound_volume", String(soundVolume)); } catch {}
    }
    if (Number.isFinite(Number(next.music))) {
      musicVolume = Math.min(1, Math.max(0, Number(next.music)));
      try { localStorage.setItem("cq_music_volume", String(musicVolume)); } catch {}
    }
    if (context?.state === "running") {
      const now = context.currentTime;
      if (soundBus) {
        soundBus.gain.cancelScheduledValues(now);
        soundBus.gain.setTargetAtTime(soundEnabled ? soundVolume * SOUND_TRIM : 0, now, 0.025);
      }
      if (musicBus) {
        musicBus.gain.cancelScheduledValues(now);
        musicBus.gain.setTargetAtTime(musicEnabled ? musicGain() : 0, now, 0.08);
      }
    }
    return { sound: soundVolume, music: musicVolume };
  }
  async function refreshGemBalance() {
    try {
      const module = await import("./auth.js");
      const profile = await module.getUserProfile();
      if (Number.isFinite(Number(profile?.stars))) setGemBalance(profile.stars);
    } catch {}
  }
  function closeReward(overlay) {
    overlay.classList.remove("is-visible"); overlay.setAttribute("aria-hidden","true");
  }
  function showReward(options = {}) {
    if (!document.body) return;
    const amount = Math.max(0,Number(options.gems)||0);
    const overlay = document.getElementById("cqRewardOverlay");
    if (!overlay) return;
    overlay.querySelector(".cq-reward-title").textContent = options.title || (amount ? "جوهرة جديدة!" : "إنجاز جديد!");
    overlay.querySelector(".cq-reward-copy").textContent = options.message || (amount ? "كودي فخور بيك! الجوهرة دي اتضافت لرصيدك." : "كودي فخور بيك! استمر في التعلّم.");
    overlay.querySelector(".cq-reward-gem").hidden = amount === 0;
    if (amount > 0) play("reward");
    overlay.classList.add("is-visible"); overlay.setAttribute("aria-hidden","false");
    if (Number.isFinite(Number(options.balance))) setGemBalance(options.balance);
    else refreshGemBalance();
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const colors=["#ffe27a","#36bfe5","#c69cff","#ff91b5","#fff"];
      for(let i=0;i<34;i++){
        const particle=document.createElement("i");
        particle.className="cq-reward-particle";
        particle.style.setProperty("--x",(45+Math.random()*10)+"vw");
        particle.style.setProperty("--y",(38+Math.random()*15)+"vh");
        particle.style.setProperty("--dx",((Math.random()-.5)*420)+"px");
        particle.style.setProperty("--dy",((Math.random()-.5)*420)+"px");
        particle.style.setProperty("--c",colors[i%colors.length]);
        document.body.append(particle); setTimeout(()=>particle.remove(),1100);
      }
    }
  }
  // Music ducks under anything that carries speech: lesson videos, Cody's voice, the live classroom.
  function applyMusicLevel(timeConstant = 0.05) {
    if (!musicBus || context?.state !== "running") return;
    const now = context.currentTime;
    musicBus.gain.cancelScheduledValues(now);
    musicBus.gain.setTargetAtTime(musicEnabled ? musicGain() : 0, now, timeConstant);
  }
  function setDuck(on) {
    const next = on ? DUCK_FACTOR : 1;
    if (Math.abs(next - duckFactor) < 0.001) return;
    duckFactor = next;
    applyMusicLevel(0.06);
    syncDock();
  }
  let speechActive = false;
  function bindDucking() {
    const isMedia = element => element && (element.tagName === "VIDEO" || element.tagName === "AUDIO");
    const sync = () => {
      let speaking = speechActive;
      if (!speaking && window.speechSynthesis) {
        try { speaking = window.speechSynthesis.speaking || window.speechSynthesis.pending; } catch {}
      }
      let playing = false;
      for (const media of document.querySelectorAll("video,audio")) {
        if (!media.paused && !media.ended && !media.muted && media.volume > 0) { playing = true; break; }
      }
      setDuck(speaking || playing);
    };
    for (const type of ["play", "playing", "pause", "ended", "volumechange"]) {
      document.addEventListener(type, event => { if (isMedia(event.target)) sync(); }, true);
    }
    document.addEventListener("cq:speech-start", () => { speechActive = true; sync(); });
    document.addEventListener("cq:speech-end", () => { speechActive = false; sync(); });
    const synth = window.speechSynthesis;
    if (synth && typeof synth.speak === "function") {
      const original = synth.speak.bind(synth);
      synth.speak = utterance => {
        try {
          utterance.addEventListener("start", () => { speechActive = true; sync(); });
          utterance.addEventListener("end", () => { speechActive = false; sync(); });
          utterance.addEventListener("error", () => { speechActive = false; sync(); });
        } catch {}
        return original(utterance);
      };
    }
  }
  function notifyAudioChanged() {
    try {
      document.dispatchEvent(new CustomEvent("cq:audio-changed", { detail: { music: musicEnabled, sound: soundEnabled } }));
    } catch {}
  }
  // A switch that reads off must mean silence: the stored value is re-checked while a track plays,
  // and the same check brings the music back when the switch is on again.
  let settingWatch = null;
  function checkStoredSetting() {
    if (document.hidden) return;
    const wanted = read(MUSIC_KEY);
    if (musicEnabled && !wanted) { stopMusic(); notifyAudioChanged(); return; }
    if (!musicEnabled && wanted && MUSIC_ALLOWED && context?.state === "running" && !orbitSource) startMusic();
  }
  function startSettingWatch() {
    if (settingWatch) return;
    settingWatch = setInterval(checkStoredSetting, 3000);
    window.addEventListener("focus", checkStoredSetting);
    window.addEventListener("pageshow", checkStoredSetting);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) checkStoredSetting(); });
  }
  function setMusicEnabled(on) {
    musicEnabled = !!on;
    save(MUSIC_KEY, musicEnabled);
    if (musicEnabled) { if (MUSIC_ALLOWED) startMusic(); }
    else stopMusic();
    syncDock();
    notifyAudioChanged();
  }
  function setSoundEnabled(on) {
    soundEnabled = !!on;
    save(SOUND_KEY, soundEnabled);
    setVolumes({});
    if (soundEnabled) play("tap");
    syncDock();
    notifyAudioChanged();
  }
  function audioState() {
    return {
      page: PLACE.name,
      area: AREA,
      musicAllowed: MUSIC_ALLOWED,
      musicEnabled,
      soundEnabled,
      playing: !!orbitSource,
      ducked: duckFactor < 1,
      position: currentPosition(),
      musicVolume,
      soundVolume,
      gains: {
        master: masterBus ? masterBus.gain.value : null,
        music: musicBus ? musicBus.gain.value : null,
        sound: soundBus ? soundBus.gain.value : null
      },
      context: context ? context.state : "none"
    };
  }
  // Diagnostic tap after the compressor: real RMS and peak of everything the page is playing.
  let meterNode = null;
  function measure(ms = 400) {
    const ctx = getContext();
    if (!ctx || ctx.state !== "running") return Promise.resolve({ error: "context-" + (ctx ? ctx.state : "none") });
    if (!meterNode) {
      meterNode = ctx.createAnalyser();
      meterNode.fftSize = 2048;
      compressor.connect(meterNode);
    }
    const data = new Float32Array(meterNode.fftSize);
    return new Promise(resolve => {
      let sum = 0, count = 0, peak = 0;
      const started = performance.now();
      const tick = () => {
        meterNode.getFloatTimeDomainData(data);
        for (let i = 0; i < data.length; i++) { const v = data[i]; sum += v * v; if (Math.abs(v) > peak) peak = Math.abs(v); }
        count += data.length;
        if (performance.now() - started < ms) { requestAnimationFrame(tick); return; }
        const rms = Math.sqrt(sum / count);
        resolve({ rms: Number(rms.toFixed(4)), peak: Number(peak.toFixed(4)), db: Number((20 * Math.log10(Math.max(1e-6, rms))).toFixed(1)) });
      };
      requestAnimationFrame(tick);
    });
  }
  const SOUND_ICON_ON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9.6h3.1L12 5.3v13.4l-4.9-4.3H4z" fill="currentColor"/><path d="M15.3 8.7a4.7 4.7 0 0 1 0 6.6M17.9 6.1a8.3 8.3 0 0 1 0 11.8" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  const SOUND_ICON_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9.6h3.1L12 5.3v13.4l-4.9-4.3H4z" fill="currentColor"/><path d="M15.8 9.7l4.4 4.6M20.2 9.7l-4.4 4.6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  function syncDock() {
    const dock = document.getElementById("cqSoundDock");
    if (!dock) return;
    const playing = !!orbitSource && musicEnabled;
    dock.dataset.state = musicEnabled ? (playing ? "playing" : "on") : "off";
    const button = dock.querySelector(".cq-sound-button");
    if (button) {
      button.setAttribute("aria-label", musicEnabled ? "الصوت مفعّل، اضغط للإعدادات" : "الصوت متوقف، اضغط للإعدادات");
      button.setAttribute("aria-pressed", String(musicEnabled));
    }
    const musicSwitch = dock.querySelector('[data-cq-audio="music"]');
    if (musicSwitch) musicSwitch.checked = musicEnabled;
    const soundSwitch = dock.querySelector('[data-cq-audio="sound"]');
    if (soundSwitch) soundSwitch.checked = soundEnabled;
    const slider = dock.querySelector('[data-cq-audio="music-volume"]');
    if (slider && document.activeElement !== slider) slider.value = String(Math.round(musicVolume * 100));
    const output = dock.querySelector('[data-cq-audio="level"]');
    if (output) output.textContent = Math.round(musicVolume * 100) + "%";
  }
  function dockLift() {
    let lift = 0;
    const vh = window.innerHeight, vw = window.innerWidth;
    if (!document.body) return 0;
    const candidates = document.body.querySelectorAll('nav, footer, [class*="nav"], [class*="bar"], [class*="dock"], [class*="toolbar"], [class*="install"]');
    for (const element of candidates) {
      if (element.id === "cqSoundDock" || element.closest("#cqSoundDock")) continue;
      const style = getComputedStyle(element);
      if (style.position !== "fixed" || style.display === "none" || style.visibility === "hidden") continue;
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (Math.abs(vh - rect.bottom) > 40) continue;
      const wide = rect.width > vw * 0.55;
      const tall = rect.height > 52 && rect.width > vw * 0.25;
      if (!wide && !tall) continue;
      lift = Math.max(lift, rect.height + (vh - rect.bottom));
    }
    return Math.round(lift);
  }
  function placeDock(dock) {
    dock.style.setProperty("--cq-lift", dockLift() + "px");
    const sidebar = document.querySelector(".space-sidebar");
    if (sidebar && window.innerWidth > 820) {
      const rect = sidebar.getBoundingClientRect();
      if (getComputedStyle(sidebar).position === "fixed" && rect.width > 120) {
        dock.style.setProperty("--cq-sidebar", Math.round(rect.width) + "px");
        dock.classList.add("is-beside-sidebar");
        return;
      }
    }
    dock.classList.remove("is-beside-sidebar");
  }
  function mountSoundDock() {
    if (!document.body || !MUSIC_ALLOWED || document.getElementById("cqSoundDock")) return;
    const style = document.createElement("style");
    style.id = "cqSoundDockStyles";
    style.textContent = `
      .cq-sound-dock{position:fixed;z-index:950;left:16px;bottom:calc(16px + var(--cq-lift,0px));display:flex;flex-direction:column;align-items:flex-end;gap:10px;direction:rtl;font-family:Cairo,"Cairo",system-ui,-apple-system,"Segoe UI",sans-serif}
      .cq-sound-dock.is-beside-sidebar{left:calc(var(--cq-sidebar,250px) + 16px)}
      @media (max-width:820px){.cq-sound-dock,.cq-sound-dock.is-beside-sidebar{left:auto;right:12px;align-items:flex-start;bottom:calc(12px + var(--cq-lift,0px))}}
      .cq-sound-button{position:relative;width:48px;height:48px;display:grid;place-items:center;padding:0;border-radius:50%;border:1px solid rgba(167,139,250,.5);background:radial-gradient(circle at 32% 26%,rgba(34,211,238,.26),rgba(17,24,43,.94) 62%),linear-gradient(145deg,#1a2240,#0a1022);color:#e9ecff;cursor:pointer;box-shadow:0 10px 26px rgba(0,0,0,.42),0 0 18px rgba(167,139,250,.24);transition:transform .18s ease,box-shadow .2s ease,border-color .2s ease}
      .cq-sound-button:hover{transform:translateY(-1px)}
      .cq-sound-button:focus-visible{outline:2px solid #22d3ee;outline-offset:3px}
      .cq-sound-button svg{width:22px;height:22px;display:block}
      .cq-sound-icon{display:none;place-items:center}
      .cq-sound-dock[data-state="off"] .cq-sound-icon--off{display:grid}
      .cq-sound-dock[data-state="on"] .cq-sound-icon--on,.cq-sound-dock[data-state="playing"] .cq-sound-icon--on{display:grid}
      .cq-sound-dock[data-state="playing"] .cq-sound-button{border-color:rgba(34,211,238,.7);box-shadow:0 10px 26px rgba(0,0,0,.42),0 0 22px rgba(34,211,238,.42)}
      .cq-sound-wave{position:absolute;inset-block-end:-7px;inset-inline-start:50%;transform:translateX(50%);display:none;align-items:flex-end;gap:2px;height:10px}
      .cq-sound-dock[data-state="playing"] .cq-sound-wave{display:flex}
      .cq-sound-wave i{display:block;width:3px;border-radius:2px;background:#5ee7f5;box-shadow:0 0 8px rgba(94,231,245,.8);animation:cqSoundWave 1.1s ease-in-out infinite}
      .cq-sound-wave i:nth-child(1){height:5px;animation-delay:0s}
      .cq-sound-wave i:nth-child(2){height:9px;animation-delay:.18s}
      .cq-sound-wave i:nth-child(3){height:6px;animation-delay:.36s}
      @keyframes cqSoundWave{50%{transform:scaleY(.4)}}
      .cq-sound-panel{width:min(274px,calc(100vw - 32px));padding:14px;border-radius:20px;border:1px solid rgba(167,139,250,.34);background:linear-gradient(160deg,rgba(24,32,58,.98),rgba(9,14,32,.98));color:#eef1ff;box-shadow:0 20px 50px rgba(0,0,0,.5);display:grid;gap:12px}
      .cq-sound-panel[hidden]{display:none}
      .cq-sound-panel__head{display:flex;align-items:center;justify-content:space-between;gap:10px;font-weight:900;font-size:14px}
      .cq-sound-close{width:30px;height:30px;display:grid;place-items:center;padding:0;border:0;border-radius:10px;background:rgba(255,255,255,.08);color:inherit;cursor:pointer}
      .cq-sound-close svg{width:15px;height:15px}
      .cq-sound-row{display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer}
      .cq-sound-row__text{display:block;min-width:0}
      .cq-sound-row b,.cq-sound-slider b{display:block;font-size:13.5px;font-weight:800}
      .cq-sound-row small{display:block;margin-top:2px;font-size:11.5px;line-height:1.6;color:#a9b3c9}
      .cq-sound-switch{appearance:none;-webkit-appearance:none;direction:ltr;flex:none;width:44px;height:25px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:#2a3352;position:relative;cursor:pointer;transition:background .2s ease}
      .cq-sound-switch:checked{background:linear-gradient(100deg,#22d3ee,#a78bfa)}
      .cq-sound-switch:before{content:"";position:absolute;top:2px;left:2px;width:19px;height:19px;border-radius:50%;background:#fff;transition:transform .2s ease}
      .cq-sound-switch:checked:before{transform:translateX(19px)}
      .cq-sound-switch:focus-visible{outline:2px solid #22d3ee;outline-offset:2px}
      .cq-sound-slider{display:grid;gap:7px}
      .cq-sound-slider>span{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .cq-sound-slider output{font-size:12px;font-weight:800;color:#8fe9f6}
      .cq-sound-slider input[type="range"]{width:100%;height:22px;accent-color:#22d3ee;cursor:pointer}
      html[data-theme="light"] .cq-sound-button{background:linear-gradient(145deg,#ffffff,#eef1fb);border-color:rgba(122,92,214,.34);color:#3b2d6b;box-shadow:0 8px 20px rgba(35,30,80,.16)}
      html[data-theme="light"] .cq-sound-panel{background:#fff;color:#241c46;border-color:rgba(122,92,214,.22);box-shadow:0 18px 44px rgba(30,25,70,.18)}
      html[data-theme="light"] .cq-sound-row small{color:#5b6480}
      html[data-theme="light"] .cq-sound-close{background:rgba(30,25,70,.08)}
      html[data-theme="light"] .cq-sound-switch{background:#cfd4e6;border-color:rgba(30,25,70,.14)}
      @media (prefers-reduced-motion:reduce){.cq-sound-wave i{animation:none}.cq-sound-button{transition:none}}
    `;
    document.head.append(style);
    const dock = document.createElement("div");
    dock.id = "cqSoundDock";
    dock.className = "cq-sound-dock";
    dock.innerHTML = '<button class="cq-sound-button" type="button" aria-expanded="false" aria-controls="cqSoundPanel" aria-label="إعدادات الصوت"><span class="cq-sound-icon cq-sound-icon--on">' + SOUND_ICON_ON + '</span><span class="cq-sound-icon cq-sound-icon--off">' + SOUND_ICON_OFF + '</span><span class="cq-sound-wave" aria-hidden="true"><i></i><i></i><i></i></span></button>' +
      '<div class="cq-sound-panel" id="cqSoundPanel" role="dialog" aria-label="إعدادات الصوت" hidden>' +
      '<div class="cq-sound-panel__head"><span>الصوت</span><button class="cq-sound-close" type="button" aria-label="إغلاق"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>' +
      '<label class="cq-sound-row"><span class="cq-sound-row__text"><b>موسيقى كودي</b><small>تعمل داخل المنصة، وتتوقف في صفحات الاختبارات.</small></span><input class="cq-sound-switch" type="checkbox" data-cq-audio="music" aria-label="موسيقى كودي"></label>' +
      '<label class="cq-sound-row"><span class="cq-sound-row__text"><b>المؤثرات الصوتية</b><small>أصوات الأزرار والإجابات والمكافآت.</small></span><input class="cq-sound-switch" type="checkbox" data-cq-audio="sound" aria-label="المؤثرات الصوتية"></label>' +
      '<label class="cq-sound-slider"><span><b>مستوى الموسيقى</b><output data-cq-audio="level">55%</output></span><input type="range" min="0" max="100" step="5" data-cq-audio="music-volume" aria-label="مستوى صوت الموسيقى"></label>' +
      '</div>';
    document.body.append(dock);
    const button = dock.querySelector(".cq-sound-button");
    const panel = dock.querySelector(".cq-sound-panel");
    const openPanel = open => {
      panel.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
      if (open) {
        const first = panel.querySelector("input");
        if (first) first.focus({ preventScroll: true });
      }
    };
    button.addEventListener("click", event => {
      event.stopPropagation();
      openPanel(panel.hidden);
    });
    dock.querySelector(".cq-sound-close").addEventListener("click", () => { openPanel(false); button.focus({ preventScroll: true }); });
    dock.querySelector('[data-cq-audio="music"]').addEventListener("change", event => setMusicEnabled(event.target.checked));
    dock.querySelector('[data-cq-audio="sound"]').addEventListener("change", event => setSoundEnabled(event.target.checked));
    const slider = dock.querySelector('[data-cq-audio="music-volume"]');
    slider.addEventListener("input", event => {
      setVolumes({ music: Number(event.target.value) / 100 });
      syncDock();
    });
    document.addEventListener("pointerdown", event => {
      if (!panel.hidden && !dock.contains(event.target)) openPanel(false);
    }, true);
    document.addEventListener("keydown", event => { if (event.key === "Escape" && !panel.hidden) openPanel(false); });
    syncDock();
    placeDock(dock);
    let resizeTimer = null;
    window.addEventListener("resize", () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => placeDock(dock), 180);
    });
    setTimeout(() => placeDock(dock), 700);
  }
  function mountControls() {
    mountSoundDock();
    if (!document.body || document.getElementById("cqRewardOverlay")) return;
    const style=document.createElement("style");
    style.id="cqExperienceStyles";
    style.textContent=`      .cq-reward-overlay{position:fixed;inset:0;z-index:10100;display:grid;place-items:center;padding:20px;background:rgba(3,7,18,.78);backdrop-filter:blur(9px);opacity:0;pointer-events:none;transition:opacity .25s ease}
      .cq-reward-overlay.is-visible{opacity:1;pointer-events:auto}
      .cq-reward-card{position:relative;width:min(420px,100%);padding:28px 22px 24px;border:1px solid rgba(255,214,107,.45);border-radius:28px;background:radial-gradient(circle at 50% 0%,rgba(255,214,107,.2),transparent 58%),linear-gradient(145deg,#171d38,#090f22);color:#fff;text-align:center;box-shadow:0 24px 90px rgba(0,0,0,.5),0 0 48px rgba(255,190,65,.16);transform:translateY(16px) scale(.92);transition:transform .35s cubic-bezier(.2,.85,.25,1.25);overflow:hidden}
      .cq-reward-overlay.is-visible .cq-reward-card{transform:translateY(0) scale(1)}
      .cq-reward-title{margin:12px 0 5px;font:900 25px/1.4 Cairo,sans-serif;color:#ffe49a}.cq-reward-copy{margin:0 0 16px;color:#d4deef;font:700 14px/1.8 Cairo,sans-serif}
      .cq-reward-gem{position:relative;margin:5px auto 0;width:104px;height:112px;display:grid;place-items:center;color:#fff2bd;font-size:54px;filter:drop-shadow(0 0 12px rgba(255,213,82,.85));animation:cqGemFloat 1.2s ease-in-out infinite}
      .cq-reward-gem:before{content:"";position:absolute;width:78px;height:78px;transform:rotate(45deg);border:2px solid rgba(255,247,204,.95);border-radius:15px 4px 15px 4px;background:linear-gradient(135deg,#fff7c4 0%,#ffc83d 35%,#a65dff 72%,#36bfe5 100%);box-shadow:inset 0 0 16px rgba(255,255,255,.8),0 0 35px rgba(255,193,55,.7)}
      .cq-reward-gem i{position:relative;z-index:1;text-shadow:0 2px 9px rgba(77,35,120,.55)}.cq-reward-cody{width:72px;height:72px;object-fit:contain;filter:drop-shadow(0 0 12px rgba(54,191,229,.45));animation:cqCodyBounce .7s ease-in-out infinite alternate}
      .cq-reward-close{min-height:46px;padding:10px 24px;border:0;border-radius:14px;background:linear-gradient(100deg,#ffd66b,#ffae47);color:#25162d;font:900 15px Cairo,sans-serif;cursor:pointer}
      .cq-reward-particle{position:fixed;z-index:10101;left:var(--x);top:var(--y);width:8px;height:8px;border-radius:2px;background:var(--c);pointer-events:none;animation:cqParticle 950ms ease-out forwards}
      .cq-gem-pickup{position:fixed;z-index:10120;inset-block-start:34%;inset-inline-start:50%;display:flex;align-items:center;gap:10px;padding:12px 18px;border:1px solid rgba(255,225,120,.7);border-radius:18px;background:linear-gradient(120deg,rgba(34,27,65,.96),rgba(12,31,54,.96));color:#fff;font:900 15px Cairo,sans-serif;box-shadow:0 0 36px rgba(255,207,72,.45);pointer-events:none;animation:cqPickupPop 1.15s cubic-bezier(.2,.8,.2,1) forwards}
      .cq-gem-pickup i{font-size:1.7rem;color:#ffe27a;filter:drop-shadow(0 0 12px #ffd66b)}
      @keyframes cqPickupPop{0%{opacity:0;transform:translate(-50%,24px) scale(.45)}18%{opacity:1;transform:translate(-50%,0) scale(1.12)}35%{transform:translate(-50%,0) scale(1)}100%{opacity:0;transform:translate(-50%,-72px) scale(1.06)}}
      .cq-celebrate-flash{animation:cqCelebrateFlash .42s ease-out}@keyframes cqCelebrateFlash{0%{filter:brightness(1)}35%{filter:brightness(1.22)}100%{filter:brightness(1)}}
      @keyframes cqGemFloat{50%{transform:translateY(-9px) rotate(4deg);filter:drop-shadow(0 0 22px rgba(255,235,128,1))}}@keyframes cqCodyBounce{to{transform:translateY(-7px) rotate(-4deg)}}@keyframes cqParticle{to{transform:translate(var(--dx),var(--dy)) rotate(240deg) scale(.1);opacity:0}}
      @media(max-width:720px){.cq-reward-card{padding:22px 16px}}
      @media(prefers-reduced-motion:reduce){.cq-reward-gem,.cq-reward-cody,.cq-reward-overlay,.cq-reward-card{animation:none!important;transition:none!important}.cq-reward-particle{display:none}}`;

    document.head.append(style);
    const overlay=document.createElement("div");overlay.id="cqRewardOverlay";overlay.className="cq-reward-overlay";overlay.setAttribute("aria-hidden","true");
    overlay.innerHTML='<section class="cq-reward-card" role="dialog" aria-modal="true" aria-labelledby="cqRewardTitle"><div class="cq-reward-gem"><i class="ri-vip-diamond-fill" aria-hidden="true"></i></div><h2 class="cq-reward-title" id="cqRewardTitle">جوهرة جديدة!</h2><p class="cq-reward-copy">كودي فخور بيك! كل خطوة بتقربك من هدفك.</p><img class="cq-reward-cody" src="' + new URL("../cody-avatar.svg", SCRIPT_URL).href + '" alt="كودي"><div><button type="button" class="cq-reward-close">رائع!</button></div></section>';
    document.body.append(overlay);
    overlay.querySelector(".cq-reward-close").addEventListener("click",()=>closeReward(overlay));
    overlay.addEventListener("click",event=>{if(event.target===overlay)closeReward(overlay)});
    window.addEventListener("keydown",event=>{if(event.key==="Escape")closeReward(overlay)});
    function showCollectible(options = {}) {
      play("correct");
      document.querySelectorAll(".cq-gem-pickup").forEach(item => item.remove());
      const toast = document.createElement("div");
      toast.className = "cq-gem-pickup";
      const icon = document.createElement("i");
      icon.className = "ri-vip-diamond-fill";
      icon.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = String(options.label || "جوهرة تم جمعها!");
      toast.append(icon, label);
      document.body.append(toast);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        document.body.classList.remove("cq-celebrate-flash");
        void document.body.offsetWidth;
        document.body.classList.add("cq-celebrate-flash");
        setTimeout(() => document.body.classList.remove("cq-celebrate-flash"), 460);
        const colors = ["#ffe27a", "#36bfe5", "#c69cff", "#ff91b5", "#ffffff"];
        for (let i = 0; i < 18; i++) {
          const particle = document.createElement("i");
          particle.className = "cq-reward-particle";
          particle.style.setProperty("--x", (48 + Math.random() * 4) + "vw");
          particle.style.setProperty("--y", (31 + Math.random() * 8) + "vh");
          particle.style.setProperty("--dx", ((Math.random() - .5) * 300) + "px");
          particle.style.setProperty("--dy", ((Math.random() - .5) * 280) + "px");
          particle.style.setProperty("--c", colors[i % colors.length]);
          document.body.append(particle);
          setTimeout(() => particle.remove(), 1000);
        }
      }
      setTimeout(() => toast.remove(), 1250);
    }
    window.CodeQuestExperience=Object.freeze({reward:showReward,collectible:showCollectible,refreshGemBalance,setGemBalance,setVolumes});
    refreshGemBalance();
  }
  function onInteraction(event) {
    if(!event.isTrusted||(!soundEnabled&&!musicEnabled))return;
    const target=event.target;
    if(!(target instanceof Element)||!target.closest("button,a[href],[role=\"button\"],.mobile-nav-item,.activity-card,.course-card,.choice-btn,.piece,.code-block,.match-item,.bug-line,.drag-piece,input,select,summary"))return;
    const ctx=getContext();
    if(ctx?.state==="suspended")ctx.resume().then(()=>{if(soundEnabled)play("tap");if(musicEnabled&&MUSIC_ALLOWED&&!orbitSource)startMusic()}).catch(()=>{});else {if(soundEnabled)play("tap");if(musicEnabled&&MUSIC_ALLOWED&&!orbitSource)startMusic();}
  }
  document.addEventListener("pointerdown",onInteraction,{passive:true});
  document.addEventListener("keydown",onInteraction);
  document.addEventListener("DOMContentLoaded",mountControls,{once:true});
  if(document.readyState!=="loading")mountControls();
  window.addEventListener("storage",event=>{if(event.key===SOUND_KEY){soundEnabled=read(SOUND_KEY);setVolumes({sound:soundVolume});syncDock()}if(event.key===MUSIC_KEY){if(read(MUSIC_KEY)){musicEnabled=true;if(MUSIC_ALLOWED&&context?.state==="running")startMusic()}else stopMusic();syncDock()}if(event.key==="cq_sound_volume"||event.key==="cq_music_volume"){const value=Number(event.newValue);if(event.newValue!==null&&Number.isFinite(value))setVolumes(event.key==="cq_sound_volume"?{sound:value}:{music:value});syncDock()}});
  document.addEventListener("cq:audio-settings-change",()=>{soundEnabled=read(SOUND_KEY);setVolumes({});if(read(MUSIC_KEY)&&MUSIC_ALLOWED)startMusic();else if(!read(MUSIC_KEY))stopMusic();syncDock();});
  document.addEventListener("visibilitychange",()=>{if(document.hidden){if(musicTimer)clearInterval(musicTimer);musicTimer=null;++musicGeneration;if(orbitSource){try{orbitSource.stop()}catch{}orbitSource=null}if(context?.state==="running")context.suspend().catch(()=>{})}else if(musicEnabled&&MUSIC_ALLOWED&&context?.state==="suspended")startMusic()});
  soundEnabled=read(SOUND_KEY);
  musicEnabled=read(MUSIC_KEY);
  // A remembered "on" only plays where music belongs: inside the platform, never on the public entry pages,
  // never in a quiz or an exam. If the browser holds sound back until a tap, the first interaction finishes the same start.
  if(musicEnabled&&MUSIC_ALLOWED&&!document.hidden)startMusic();
  bindDucking();
  startSettingWatch();
  window.CodeQuestAudio=Object.freeze({play,refreshGemBalance,setGemBalance,setVolumes,setMusic:setMusicEnabled,setSound:setSoundEnabled,state:audioState,measure});
})();
