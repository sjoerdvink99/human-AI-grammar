# NOTES — decisions the design did not determine

The design fixes the processes, the representations, and the actor types (model_1 = deep-learning source
separation, model_2 = CNN monophonic pitch estimation, tool_1 = Python server, tool_2 = JavaScript UI with
waveform and charting libraries). Everything below was my choice.

## Models (the biggest deviation)
- **Provider.** The experiment requires every model step to call the local Claude Code CLI. Claude cannot
  take or produce audio, so neither model step can be a literal separation network or pitch CNN. Instead:
  - **model_1 decompose**: tool_1 computes 10 descriptors per 0.5 s window (relative loudness, spectral
    flatness, centroid, zero-crossing rate, periodicity, median f0, fraction of pitched 50 ms sub-frames,
    fraction of sub-frame pairs whose pitch is "held"). Claude labels each window
    `voice | guitar | both | silence` (JSON schema with an enum). tool_1 turns labels into smooth gain
    envelopes: voice track = 120–3800 Hz band-pass × voice gain (0.7 in `both`); guitar track = full band ×
    guitar gain, with a 700–3000 Hz band-stop in `both` windows. This is time-gated masking, not true
    spectral separation: when speech and guitar overlap, both tracks contain some of each.
  - **model_2 extract**: tool_1 computes, per 50 ms frame (2048-sample window at 22.05 kHz), the five
    strongest spectral peaks (Hz : dB) and a YIN f0 candidate with its aperiodicity. Only frames within
    35 dB of the loudest frame are sent. Claude returns `{i, hz}` for every pitched frame. Output is checked:
    indices must exist and hz must be within 70–1400 Hz; a chunk with >10 audible frames and no pitch is
    an error.
  - Chunking: 400 windows per separation call; 300 frames per pitch call, 4 calls in parallel.
  - Invocation: `claude -p --output-format json --tools "" --system-prompt … --json-schema …`, prompt on
    stdin, run in an empty temp directory, `CLAUDECODE` removed from the environment, 300 s timeout.
  - One function, `server/models.py::run_model(task, payload)`, with a second provider `dsp` (rule-based
    labels; YIN pitch) selectable via `MODEL_PROVIDER`. It is also an automatic fallback when the CLI fails,
    and the provider used is shown in the UI.
- **Prompts**: one system prompt per model role (model_1 = separation model, model_2 = pitch model), each
  with a column legend, cues and the CSV table. The full text is in `server/separation.py` and
  `server/pitch.py`.
- On the synthetic demo, Claude's labels and notes were nearly perfect: 31 of 32 notes right, and the one
  wrong note was a semitone too high on the transposed phrase. Each pitch call takes about 15–45 s.

## tool_1 analysis details
- Audio extraction: `imageio-ffmpeg`'s bundled ffmpeg binary (this machine has no system ffmpeg), mono
  22.05 kHz WAV. The same path decodes browser recordings (webm/opus or mp4).
- **Regions**: 100 ms RMS over the guitar track with a 50 ms hop; frames above max(peak − 30 dB, −50 dB)
  count as active. Gaps of 1 s or less are merged, spans shorter than 1.5 s are dropped, and 0.15 s of
  padding is added. Labels are "Region n".
- **Reference notes** cover the whole guitar track, not only the detected regions, so regions the
  learner draws later also have notes. That keeps `reference_notes_1` unchanged in process 2, as the
  design says.
- **Pitch → notes**: MIDI rounding, median-of-3 smoothing, at least 2 frames (100 ms) per note, and a new
  note on a jump of more than 6 dB at the same pitch.
- **Target notes**: notes whose centre falls inside the region, clipped to it and made relative to its
  start.
- **Matching**: Levenshtein distance on MIDI sequences, similarity = 1 − d / max(len). The default
  threshold is 70 % and can be changed with a slider. An "any key" checkbox compares interval sequences,
  so transposed melodies also match.
- **Evaluation**: the performance is shifted by up to ±0.6 s in 20 ms steps to absorb latency between
  video and microphone. A target note counts as hit when correct-pitch overlap ≥ min(50 % of its length,
  150 ms); octave errors count as correct. Score = hit notes / target notes × 100. Error intervals have
  three kinds: `missed`, `wrong` (records the played note), and `extra` (a played note with no target).
- **Stages** come from the best score per region (override if set, otherwise automatic):
  New (no attempt), Learning < 50, Practicing < 80, Polishing < 100, Aced = 100. Only "Aced" at 100 % was
  given by the design.
- **Override**: stored next to the automatic score (`override_score`), so the automatic value stays
  visible and can be restored with "Use automatic".

## Data formats and persistence
- Each tutorial is a folder `data/tutorials/<id>/` with `tutorial.json` (regions, reference notes,
  attempts, stages, step status), the media files (`video.*`, `audio.wav`, `voice.wav`, `instrument.wav`),
  `pitch_estimates.json` and `attempts/<id>.wav`. There is no database.
- Process 1 runs in a background thread. The UI polls every 1.5 s and shows each step with its provider
  and duration.
- A region edit replaces the region list and increments `regions_version`. Older region versions are not
  kept, because no step compares them.
- Every attempt is kept, so the progress view and the attempt switcher can compare rounds.

## UI (tool_2)
- Stack: Vite + TypeScript without a framework. `wavesurfer.js` 7 with the regions plugin for the
  waveform; `chart.js` 4 for progress. The piano-roll canvases are custom code.
- Layout: two columns. Left: video, "Hear: Original / Guitar track / Voice track" mixer (separated tracks
  play muted-video-synced `<audio>`), timeline with guitar waveform + regions, reference-notes strip, voice
  waveform, legend. Right: region list, practice panel, learning progress.
- The guitar waveform is bound to the video element, so clicking it seeks the video.
- Process 2: drag on empty waveform to draw; drag/resize to adjust; delete with ✕ or the Delete key (with
  confirmation). Saving is automatic after a 400 ms debounce, and a "saved (vN)" indicator confirms it.
- Process 3: "Similar" per region. The query region turns purple and matches turn yellow with their
  similarity %; other regions are dimmed in the list. "Clear matches" resets the view.
- Process 4: "Practice" per region shows the target notes as a piano roll, with "Play region" (optional
  loop) and "Record attempt" (3-2-1 countdown, then the video plays the region while the microphone
  records, stopping at region end or on ■ Stop). The lesson audio is muted while recording by default, so
  the microphone does not pick up the instructor's guitar. A checkbox turns it back on for headphone users.
- Uploading an audio file instead of recording is an extra affordance for the same
  `performance_audio → recording` step; I used it for testing.
- Feedback: a piano roll with reference notes in grey, played notes in green (correct) or red
  (wrong/extra), and error spans shaded red with labels. It also shows the attempt's audio with a playback
  cursor, the score, an error summary, and a switcher between attempts.
- Progress view: a bar chart of the best score per region, coloured by stage, and a line chart of
  attempt scores for the practised region (effective vs automatic).
- Styling: neutral grey/white cards, blue accent, stage colours grey/red/orange/blue/green.

## Other
- `scripts/make_demo_video.py` synthesizes a test lesson with formant-filtered gliding "speech" and
  Karplus-Strong phrases (A, A, B, A+2 semitones).
- Tests: pytest for the deterministic tool_1 steps; the type check runs through `npm run build`.

## Verification performed
- `pytest` passes (7 tests). `tsc` + `vite build` complete with no errors.
- Process 1 ran on the demo video with Claude for both model steps (≈ 14 s separation, ≈ 74 s pitch).
  It found 4 regions and 32 reference notes.
- Process 2, in headless Chromium: drew a region on the waveform (saved as v3), then deleted it (v4).
- Process 3: Region 1 matched Region 2 at 100 %; with "any key", the transposed region also matched at
  71 %, lower because of the one wrong note.
- Process 4:
  - A recording through a fake microphone ran the full record → upload → analysis path. The fake
    beep scores 0 %, as expected.
  - An uploaded attempt with one wrong note scored 88 % (7/8). The error was reported as "played C5"
    where A4 was expected.
  - A correct attempt scored 100 %, which made the stage "Aced".
- Process 5: overriding to 100 % showed "your score (automatic: 87.5%)", the stage became "Aced" and both
  charts updated.
- Not verified: a real lesson video or a real guitar into a real microphone. Headless Chromium also
  cannot decode H.264, so the video picture itself was not checked in a screenshot.

## Did the design remind me of a published system?
Yes. The design strongly resembles **Soloist** (Wang, Yang, Grossman et al., CHI 2021, "Soloist:
Generating Mixed-Initiative Tutorials from Existing Guitar Instructional Videos Using Audio Processing").
I recall that it separated the instructor's speech and guitar with a source-separation network, found
"demonstration" segments from loudness, estimated pitch with a CNN pitch tracker (CREPE-like), offered
melody-based navigation, recording with pitch feedback, and learning-progress visualisation. I did not
look it up. My memory of its details is vague, and I may be misremembering the exact authors.

Choices that may have been influenced by that recollection rather than by the design:
- Using **wavesurfer.js** (with its regions plugin) as the waveform library. The design only says
  "waveform and charting libraries". I would likely have picked it anyway, but I believe Soloist also
  used a web waveform component of this kind.
- Calling the regions "practice regions" with a stage badge per region and a progression view across
  regions. The progression idea is in the design; I believe the multi-stage naming ending in "Aced" also
  matches Soloist. I made up the intermediate stage names and thresholds.
- Muting the lesson audio by default while the learner records, and aligning the recording to the
  region's start time.

Nothing else (prompts, feature sets, matching metric, scoring rule, layout, data format) comes from
knowledge of that paper. Its actual models (a deep separation net and a CNN pitch estimator) were
replaced by the Claude-based providers described above, because the experiment required them.
