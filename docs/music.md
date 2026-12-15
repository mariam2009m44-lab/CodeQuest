# Platform music and sound

One audio system serves the whole platform: `js/game-audio.js`. `js/theme.js` injects it on every themed page
(`<script data-cq-platform-audio>`); the pages that do not use `js/theme.js` load it directly
(`course-path.html`, `java-lessons.html`, `python-lesson.html`, `python-exam.html`, `learning.html`,
`live-classroom.html`, `learning-studio/index.html`, `learning-studio/project.html`, `learning-studio/pilot.html`).

## Where music plays

| Page | Track |
| --- | --- |
| dashboard, achievements, profile, progress, leaderboard, avatar, settings, parent, live-academy, vr-lab | `area-home.ogg` |
| course-path, python-lesson, java-lessons, lecture, languages, lang-intro, levels, chapters, projects, playground, studio, learning, learning-studio | `area-lesson.ogg` |
| games, game-* | `area-games.ogg` |
| shop, store | `area-shop.ogg` |
| any other page inside the platform | `area-home.ogg` |

Music never starts on:

- **public pages** - `index`, `articles/*`, `resources`, `projects-showcase`, `competitions`, `academy-hub`,
  `academy-community`, `academy-registration`, `instructor-portal`, `contact`, `privacy`, `terms`, `cookies`,
  `login`, `signup`, `placement`, `v` (certificate verification), `404`, `learning-studio/certificate`, `learning-studio/verify`.
  A remembered "on" setting does not start a track there.
- **graded screens** - `python-exam`, `quiz`, `lesson-test`, `final-exam` (`SILENT_PAGES` in the script).
  No music and no sound control, so nothing competes with a timed test.

The rules live in `pagePlace()` at the top of `js/game-audio.js`. A page that is not listed as public or silent
counts as inside the platform.

`area-exam.ogg` is kept in `assets/audio` but nothing plays it now that the graded screens are quiet.

## Keys and levels

| Thing | Value |
| --- | --- |
| music on/off | `localStorage.cq_music` (`on` / `off`, off by default) |
| sound effects on/off | `localStorage.cq_sound` (off by default) |
| music volume | `localStorage.cq_music_volume`, default `0.55` |
| effects volume | `localStorage.cq_sound_volume`, default `0.7` |
| playhead for the next page | `localStorage.cq_music_pos` (track url, position, time) |

Gain chain: `master 0.85` -> `musicBus = musicVolume x 1.07 x duck` and `soundBus = soundVolume x 1.6`,
then a compressor (-18 dB threshold, 3:1) before the destination.

The loops are normalised to RMS `0.125` (-18 dBFS), so at the default setting music lands around
**-24 dBFS RMS** and the effects sit above it around -24 dBFS peak. Music therefore stays under a lesson
video or Cody's voice instead of fighting it.

**Ducking**: whenever a `<video>`/`<audio>` on the page is playing, or `speechSynthesis` is speaking, the music
bus drops to 32% of its level (about -10 dB) and comes back when the speech stops. Pages that speak through a
custom player can dispatch `cq:speech-start` / `cq:speech-end` on `document`.

## The control

`#cqSoundDock` is mounted by the script on every page where music is allowed: a round button in the platform's
navy/purple style at the bottom-left of the desktop layout (bottom-right on phones, clear of the install button),
lifted above any fixed bottom bar. It opens a small panel with the music switch, the effects switch and the music
level. The button shows the equalizer bars while a track is playing.

The dock is not mounted on public or graded pages, so nothing invites a visitor to start music there.

## Track files

All six files are original (see `scripts/compose-area-loops.py`), 44.1 kHz stereo Vorbis (`-q:a 4`), normalised to
RMS 0.125 with a -1.5 dBFS peak ceiling. Each loop is bar-aligned and gets an 8 ms equal-power crossfade at the
seam, so the wrap from the last sample to the first is a normal sample-to-sample step and cannot click or gap.

Rebuild one:

```bash
ffmpeg -i assets/audio/area-lesson.ogg -ac 2 -ar 44100 -f f32le /tmp/in.f32   # then crossfade + normalise
ffmpeg -f f32le -ar 44100 -ac 2 -i /tmp/out.f32 -c:a libvorbis -q:a 4 assets/audio/area-lesson.ogg
```

## Checks

- `tests/browser/audio-areas.test.cjs` - which track each page asks for, and that public/graded pages stay quiet.
- `tests/browser/audio-continuity.test.cjs` - the next page continues the same track from its saved position.
- `tests/browser/audio.test.cjs` - settings changes do not restart the track; background pause/resume.
- `tests/browser/orbit-loop-check.cjs` - the loop seam jump stays under 0.02.
- `node tests/browser/record-audio.cjs` records 11 s of music plus one effect to `/downloads/codequest-audio-preview.webm`
  for listening or for `ffmpeg -af volumedetect`.
