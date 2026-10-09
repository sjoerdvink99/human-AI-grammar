# NOTES — decisions the design did not determine

The design gives only typed expressions. It has no goal, no description, no representation descriptions, no
references and no images, and every identifier is opaque (`r1`…`r23`). Every meaning below is my inference.

## 1. What the system is (interpretation)

| Id | Design type | What I made it |
|---|---|---|
| r1 | artifact multimodal | uploaded music video (any format ffmpeg decodes, including audio-only files) |
| r2 | artifact audio | its audio track (stereo 44.1 kHz WAV) |
| r3 / r4 | artifact audio | vocals stem / accompaniment stem. I chose which is which: r3 = vocals, because r5 is extracted next and vocals are what phrases are cut from |
| r5* | selection spatial | phrase segments (time regions) on the timeline |
| r6* | artifact numeric | per-segment pitch contours (Hz, 20 ms frames) |
| r7* | artifact numeric | note events `{start,end,midi}` |
| r8 | artifact multimodal | practice view: video, track switcher, phrase timeline, piano roll |
| r9 | selection spatial | brushed time × pitch box on the piano roll |
| r10* | selection spatial | similar passages (time × pitch boxes) |
| r11 | artifact visual | match map: whole-song strip plus ranked list |
| r12 | selection spatial | the phrase chosen for practice |
| r13* | artifact numeric | reference notes of that phrase |
| r14 | artifact multimodal | playback of the phrase clip (video + accompaniment, guide vocals optional) |
| r15 | artifact audio | the user's sung take (microphone) |
| r16 | artifact audio | processed take: latency-trimmed, mono, 16 kHz WAV |
| r17 | artifact numeric | pitch contour of the take |
| r18 | artifact numeric | take pitch as frame-level MIDI |
| r19 | evaluation numeric | `{score, toleranceCents}`. P5 has the human *modify* r19 and then re-*assign* labels, so I read r19 as containing the threshold the labels depend on. Score = % of reference-note frames sung within tolerance |
| r20* | evaluation spatial | off-pitch regions (time spans beyond tolerance, ≥ 0.1 s) with mean cents |
| r21 | artifact multimodal | feedback view: the take's contour over the reference notes, playable alone, with accompaniment, or against the original |
| r22* | label categorical | one label per reference note: `on-pitch`, `sharp`, `flat`, `missed` |
| r23 | artifact visual | per-note deviation bar chart (cents) with the tolerance band, plus a list of off notes |

Actor instances: I made **tool_1** the deterministic analysis tools (server DSP + `shared/analysis.js`) and
**tool_2** the browser media/render engine. That is why every `compose`, `execute` and visual `translate` happens
in the browser. **model_2** is the same pitch extractor in P1 and P4 because the design reuses the instance name.

Triggers (the design has no process descriptions):
* P1 starts when a video is uploaded and runs automatically. The browser polls and shows each step with its time and model provider.
* P2, P3 and P4 are tools in the same workspace, on tabs. P3 starts when the user releases a brush on the piano roll. P4 starts with **Sing**.
* P5 runs on every tolerance-slider change.
* P2 edits stay local until **Save changes** (with **Revert**). P3 and P4 use the current, possibly unsaved, segments.

## 2. Model steps: how a language model fills audio roles

The brief says to run every model step through the Claude Code CLI. A language model cannot read or write
waveforms, so each model step is split: deterministic code produces a compact numeric description, Claude returns
a structured decision through `--json-schema`, and deterministic code applies it. The whole step sits in
`server/model.js`, and every call goes through `runModel()` in `server/provider.js`. To swap the provider,
re-implement `runModel()`. `MODEL_PROVIDER=local` uses built-in deterministic defaults. If the Claude CLI fails
or times out (default 240 s), the step falls back to the local implementation and the UI shows "fallback".

* **model_1 decompose**: features = L/R correlation, side-to-mid energy, and mid/side energy in 6 bands. Claude returns `{vocal_low_hz, vocal_high_hz, side_gain, vocal_gain, rationale}`, which is clamped to safe ranges. An ffmpeg filter graph then produces vocals = band-passed mid and accompaniment = mid outside the band + scaled side. This is a crude, mid/side + band-split separator, not a neural one. With a real separation model (for example a Demucs-style service), only `decompose()` would change. The rationale appears in the pipeline panel.
* **model_2 extract**: YIN (in JS) gives frame pitch candidates. These are sent to Claude as MIDI values rounded to 0.5, with `-` for unvoiced and `?` for low confidence. Claude returns only corrections, `octave_fixes` and `unvoiced` frame ranges. The output is small and the result cannot invent pitches. Prompts are in `server/model.js`.
* CLI call: `claude -p "<system>\n\n<prompt>" --output-format json --json-schema <schema>` with `CLAUDECODE` deleted from the env. The answer is read from `structured_output`, with loose JSON parsing of `result` as a fallback.

## 3. Algorithms and parameters (tool steps)

* Audio extraction: ffmpeg-static, stereo 44.1 kHz PCM.
* Segmentation: 20 ms RMS on vocals. Threshold = max(95th percentile − 22 dB, −55 dB). Gaps < 0.35 s are merged, runs < 0.6 s dropped, phrases > 12 s split at the quietest frame in their middle half, and each phrase padded by 0.1 s.
* YIN: 40 ms window, 20 ms hop, 75–1000 Hz, threshold 0.15, parabolic interpolation.
* Notes: 5-frame median smoothing. A new note starts when pitch moves > 0.8 semitones from the running median. Minimum note length 0.1 s. Pitch = median MIDI (fractional, so intonation is preserved).
* Notes live on the global timeline, not inside segments, so P2 edits never invalidate r7 (r7_1 is carried unchanged, as the design requires). A note belongs to a phrase if its centre lies inside it.
* Matching: the query is the notes whose centre lies in the brushed box (at least 2). Every equal-length window of consecutive notes is compared by pitch shape after removing the mean transposition, plus 0.5 × mean |log2| inter-onset-interval ratio. Windows that overlap the query or span long gaps are skipped. Results have distance ≤ 1.2, are non-overlapping, top 12. Similarity % = 1 − distance/1.2.
* Evaluation: frames are compared only inside reference notes. Cents are **octave-folded** to ±600, so someone singing an octave lower is not penalised. Default tolerance is 50 cents (slider 10–150).
* Labels: `missed` if < 30 % of the note's frames are voiced. Otherwise `on-pitch` if |mean cents| ≤ tolerance, else `sharp` or `flat` by sign.
* Take processing: MediaRecorder with echo cancellation, noise suppression and AGC turned off. The take is decoded with Web Audio, trimmed by a user-set latency (default 120 ms), resampled with OfflineAudioContext to 16 kHz mono, and encoded as WAV.
* Recording runs while the phrase plays (accompaniment, optionally with guide vocals). This is how I read the r14 → r15 order: the clip is the backing the user sings to.
* The feedback view shows the take shifted into the reference octave, to match the folded evaluation.

## 4. Stack, layout, styling, data

* Node 20 + Express, `multer` for upload, `ffmpeg-static`. No database: each project is `data/<id>/project.json` plus media files. The take WAVs are kept in `data/<id>/takes/`, but only the latest take's feedback is kept in the UI. The design has no comparison step, so there is no take history.
* Frontend: vanilla ES modules, no build step. All drawing is on canvas, with a dark theme.
* Layout: a header with a project picker and upload button. Left side: video, transport with a track switcher (Original / Accompaniment / Vocals / Acc + guide), phrase timeline, then piano roll. Right side: three tabs, Phrases (P2), Find similar (P3), Practice (P4/P5).
* Piano roll: 12 s window that follows the playhead. Click seeks, drag brushes, wheel scrolls, ctrl/⌘+wheel zooms.
* Timeline: drag phrase edges to resize. Click selects and seeks. Buttons for add at playhead, split at playhead, merge with next, delete, save, revert. Edges cannot cross neighbouring phrases.
* Colours: notes are blue, the query yellow, matches magenta. Labels: on-pitch green, sharp orange, flat violet, missed grey.
* API: `POST /api/projects` (multipart `video`), `GET /api/projects[/:id]`, `PUT /api/projects/:id/segments`, `POST /api/projects/:id/takes` (raw `audio/wav`), static `/files/:id/…`.
* Tests: `node --test` unit tests for the analysis functions, plus `scripts/make-fixture.js` for a synthetic song video. I verified end to end with the real Claude CLI: all 16 notes of the fixture were recovered exactly, and matching found the repeated and the +2-semitone transposed phrase. I drove P2–P5 in headless Chromium with a fake microphone (a +51-cent detuned take was labelled sharp at 50 ¢ and on-pitch at higher tolerance).

## 5. Did the design remind me of a specific published system?

Not confidently. The overall shape is a **singing-practice / karaoke-learning tool built from an arbitrary music
video**: separate the vocals, find phrases, transcribe the melody, let the user correct the analysis, find
repeated passages, then record, pitch-track, score and colour each note. That matches a family of systems I know
in general terms, but I cannot name one paper that it reproduces.
* The **user correction of automatic music analysis** (P2) and **finding similar/repeated sections** (P3) reminded me loosely of Masataka Goto's Songle / active music listening work. This was the only specific association, and it is weak.
* The **per-note sharp/flat colouring with a tolerance band**, the **octave-folded cents comparison**, the **piano-roll display of the reference melody with the singer's live contour over it**, and the **"sing along with accompaniment only, headphones on"** flow come from general familiarity with commercial singing trainers and karaoke games, not from the design.
* The choice of **YIN**, **mid/side band-split separation**, **semitone note segmentation** and **transposition-invariant melodic matching** comes from general music-information-retrieval knowledge. A real system of this kind would probably use a neural separator (e.g. Spleeter/Demucs) and a neural pitch tracker (e.g. CREPE). I couldn't use them here because the model steps had to run through the Claude CLI.
* The core interpretation itself, that r1 is a *music video* and the system is for *singing practice*, is inferred from the media types and the audio decompose → pitch → evaluate chain. It is not stated anywhere in the design.
