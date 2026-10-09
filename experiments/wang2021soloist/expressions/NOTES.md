# NOTES — decisions the design did not determine

The design gives only the five process expressions: no name, goal, description, representation
descriptions, references, or images. Everything below was my choice.

## Interpretation

- **Domain.** I read `video → audio → voice_track + instrument_track → regions → pitch_estimates → reference_notes → tutorial`,
  plus `performance_audio`, `recording`, `score`, `error_intervals`, `region_stages`, as a **singing-practice tutor
  built from a music video**. Regions = sung phrases (time intervals; "spatial" read as position on the timeline).
- **P2 (human modify tutorial + regions).** Editing phrase boundaries/names (drag edges, numeric start/end,
  split, merge with next, delete, add, undo). `reference_notes_1` stays unchanged, as the design says,
  so regions moved into parts with no analysed pitch have no notes. Each edit bumps `tutorial.version`.
- **P3 (match).** "Find phrases with the same melody" — transposition- and octave-tolerant DTW over note contours.
- **P4 (practice).** Listen (reference playback), Sing (backing + optional quiet guide voice, 1 s lead-in,
  mic recording), automatic analysis, scored feedback, per-phrase stage, progress view.
- **P5 (human modify score).** A self-assessment slider that overrides the computed score (`score_2` stored as
  `Attempt.selfScore`), after which stages and the progress view are re-derived. "Reset" restores `score_1`.
- **Triggers.** P1 runs on upload; P3 on "Find similar"; P4 starts on selecting a phrase in the Practise tab;
  P5 on "Apply my score". Stages are re-derived whenever attempts or regions change.

## Model steps (deviation to note)

- The instructions said to implement every model step with the Claude Code CLI. The CLI is text-only and cannot
  hear audio, so:
  - **model_1 decompose** (source separation) runs as a **local DSP stand-in** behind the same `callModel()`
    function: STFT centre-channel soft mask (in-phase inter-channel coherence^8 × 120 Hz–7 kHz band weight).
    It works for centre-panned vocals in stereo mixes; on mono input it is only a band-pass. A real separation
    model (e.g. a Demucs-style network) can replace it behind `callModel('decompose')`.
  - **model_2 extract** (pitch) uses Claude: deterministic code computes up to three YIN pitch candidates per
    40 ms frame plus loudness; Claude chooses the sung f0 per frame (resolving octave errors / unvoiced frames)
    and returns `{"f0":[...]}`. The server validates the length and snaps each value to a listed candidate or 0,
    so the model cannot invent pitches. On any failure the client falls back to a local Viterbi tracker over the
    same candidates. A header dropdown switches between Claude and the local tracker (persisted in localStorage).
  - In P1 one Claude call is made per phrase, 4 in parallel (server-side semaphore). P1 and P4 use the same
    model_2 prompt, as the design uses the same `model_2` instance.
- CLI invocation: `claude -p --output-format json` with the prompt on stdin, `CLAUDECODE` removed from the
  environment, optional `--model` from `CLAUDE_MODEL`, 180 s timeout; the `result` field is parsed for a JSON object.

## Algorithms / data formats

- Analysis sample rate 22.05 kHz (via `OfflineAudioContext.decodeAudioData`; no ffmpeg needed). The browser must
  be able to decode the video's audio codec (MP4/AAC, WebM/Opus work in Chromium). Audio files are also accepted.
- Phrase extraction: 50 ms RMS frames, threshold = max(p10 + 0.4·(p95−p10), p95 − 30 dB), gaps < 0.4 s closed,
  phrases < 0.8 s dropped, phrases > 12 s split at their quietest point, 0.1 s padding.
- Notes: voiced frames grouped while within 0.7 semitone of the running median (2-frame confirmation for a change),
  min 0.1 s; reference notes rounded to semitones and same-pitch neighbours merged; performed notes keep mean pitch.
  Added an **octave-outlier correction** in this translate step (a note ≥ 9 st from both neighbours that lands
  within 5 st after ±12 is shifted) after seeing Claude make one octave error in testing.
- Evaluation: share of target-note time (20 ms steps) where a performed note lies within ±50 cents,
  **octave-folded** (singing an octave lower counts as correct); best alignment searched over ±0.3 s.
  Error intervals: runs ≥ 0.1 s of sharp / flat / missed, plus "extra" singing ≥ 0.2 s outside target notes.
- Stages (categorical): `new` (no attempt), `learning` (<50), `practicing` (50–79), `mastered` (≥80), from the
  latest attempt; in P4 a missed stretch > 0.5 s caps at practicing; in P5 the human score decides alone.
- Persistence: project JSON (regions, notes, pitch, attempts, version) on the server in `data/<name>-<size>.json`;
  reloading the same file reuses it (audio steps are recomputed; "Re-analyse" ignores the cache).
  Audio, recordings and earlier tutorial versions are kept only in memory (undo stack of 30 region versions).

## Layout, styling, interaction

- Single page. Landing: drop zone, pitch-model selector, P1 step list with progress.
- Main view: muted video (stems are played through Web Audio in sync) + transport + voice/instrument mix sliders +
  progress view (stage bar, legend counts, per-phrase strip); full-width SVG timeline with phrase blocks coloured
  by stage and a reference-note strip; selected-phrase action bar.
- Right panel tabs: Practise / Similar phrases / Edit regions. Piano rolls are SVG (grey target bars, orange pitch
  line, coloured error bands; pitch shown octave-aligned with a notice).
- Colours: neutral greys, blue primary, stage colours grey / orange-red / amber / green, purple for matches.
- Libraries: React 18 + Vite 5 + TypeScript, Vitest; server is plain Node `http` (no dependencies).
  Recording uses `ScriptProcessorNode` (deprecated but simple; AudioWorklet would be the upgrade).

## Verification

- `tsc` clean, `vite build` OK, 7 unit tests pass (pitch tracking, separation, regions, evaluation incl. octave,
  matching with transposition, stages, octave correction).
- Headless Chromium walkthrough with a synthetic stereo song and a fake microphone: P1 (3 phrases, 15 notes,
  pitch via Claude, ~7–9 s), P3 (found the transposed repeat, 99 %, +2 st), P2 (split → v2, undo → v3),
  P4 (octave-down singing scored 95, aligned +160 ms, stage → mastered), P5 (self-score 30 → stage learning).
  Not tested: real music videos and a real microphone.

## Did the design remind me of a published system?

Yes, loosely. The pipeline (separate vocals from a music video, transcribe the vocal melody, segment the song,
let a learner practise segments with pitch feedback and track progress) resembles research and commercial
singing-practice tools built on source separation and pitch tracking — I am thinking of HCI papers on learning
to sing from YouTube/music videos with automatic vocal separation (e.g. work around *"Sing-along / karaoke
tutorials generated from music videos"*), and of karaoke-style apps (SingStar-like pitch lanes, Smule, Yousician
for voice). I cannot name one specific paper with confidence. Choices that came from that general knowledge
rather than from the design: reading the system as a singing tutor at all; piano-roll / pitch-lane feedback;
octave-tolerant scoring; ±50-cent tolerance; the "find similar phrases" interpretation of P3 as repeated melodic
segments (choruses); stage labels of the learning→mastered kind; guide-voice volume and lead-in for practice.
