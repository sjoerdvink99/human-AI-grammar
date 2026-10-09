# NOTES — decisions the design did not determine

`design.json` contains only the three process expressions. It has no goal, no descriptions, no representation
descriptions, no references, and no images. Almost everything about **what** the system is for therefore had to be
inferred. Below is every open decision and what I chose.

## 1. Domain interpretation (the biggest decision)

| Design fact | Inference |
| --- | --- |
| a collection of formal artifacts `r2*` present from the start | a **library of synthesizer presets** written in a small patch language |
| `model_2 match` (non-generative) yields one formal artifact `r5` from it | **retrieval** of the closest preset |
| `model_1 generate` → `r6 instruction record` → `tool_1 modify` → `r7 formal` | the model writes **parameter edits**, which deterministic code applies to the preset |
| `tool_2 translate` → `r8 audio + r9 visual` | **offline synthesis** to WAV, plus a **spectrogram** image |
| `model_3 generate~` → `r11 audio`, `tool_3 evaluate` → `r12 evaluation language` | a second model makes a **reference sound**, and deterministic audio analysis compares it with the user's sound in prose |
| `r10 instruction categorical` | the **style of the reference**: faithful / brighter / darker / punchier / softer / wilder |
| `tool_4 compose` → `r13 artifact record*` | **suggested spec changes** (field, current, suggested, reason) |

Other readings were possible, for example music notation or live-coding code rendered to audio and a score. I chose
synth patches because the "library → match → small edits" pattern fits presets best.

## 2. Representation contents (no descriptions were given)

- **r1**: free text, at most 2000 characters, must not be empty.
- **r3 SoundSpec**: name, category (pad|bass|lead|pluck|keys|fx|percussion), note (scientific pitch, clamped to C1–C7), duration (0.05–6 s), six 0–1 scales (brightness, warmth, attack, release, movement, noisiness), up to 8 tags, and notes. `validateSpec()` enforces this every time r3 is produced, both from model output and from human edits.
- **r4\***: 3–5 short phrases, each under 200 characters (the prompt asks for under 15 words).
- **r2\*/r5/r7 SynthPatch DSL**: my own line-based language. Sections are osc1, osc2, noise, filter, fenv, amp, lfo, fx, note. Each parameter has a typed range (`PATCH_SCHEMA`). A leading `#` comment holds the description.
- **r6**: `{section, param, value, reason}[]`. tool_1 clamps numbers into range and rejects unknown sections or parameters and invalid enum values. Rejected edits are shown to the user.
- **r8**: 44.1 kHz mono 16-bit WAV, normalised, at most 9 s.
- **r9**: 600×200 PNG spectrogram, log frequency 30 Hz–16 kHz, 80 dB range, magma-like colour ramp.
- **r12**: a one-line summary followed by one sentence per measured aspect, sorted by size of difference.
- **r13\***: only differences of at least 0.1 on the normalised scale. The suggested value moves the current spec value 80% of the way toward the measured difference.
- **Library**: 15 hand-written presets: pads, basses, leads, plucks, keys, organ, fx, and drums.

## 3. Model steps and prompts

- **Provider**: Claude Code CLI, `claude -p --output-format json --tools "" --json-schema <schema> --system-prompt <role prompt>`, with `CLAUDECODE` removed, all behind `callModel()` in `server/llm.ts`. The CLI's `structured_output` is used, with a fallback that extracts JSON from the result text.
- **model_1** ("expert synthesizer sound designer"): three prompts, one per operation:
  - expand: request + library summary → spec + phrases
  - describe: edited spec + old phrases (+ suggestions) → new phrases
  - planEdits: spec + phrases + preset text + schema (+ suggestions) → edits
- **model_2** ("retrieval model, only chooses"): the JSON schema limits `presetId` to an enum of the library ids, so it cannot invent one. If the call fails, the app falls back to lexical keyword overlap and says so in the match reason.
- **model_3** ("reference-sound generator"): no audio-generation model is available locally. model_3 therefore writes a complete reference patch from scratch, and the same step renders it to audio, so only the audio (r11) leaves the step. Parse errors trigger one retry that includes the error message. This is the largest departure from what the design probably intended (a real text-to-audio model). Swapping one in only requires changing `/api/reference`.
- **Distinct model roles**: separate system prompts. Each role can also use a different model through the `MODEL_1`/`MODEL_2`/`MODEL_3` env vars; the default is the CLI's default model for all three.
- **planEdits post-validation**: if the model leaves out `note.pitch` or `note.length`, they are added from r3, so the audition note always follows the spec.
- **Process 3 context**: model_1 receives the whole r13\* collection, as the design's state lists it. The prompt tells it that the spec is authoritative and that suggestions not reflected in the spec should be ignored.

## 4. Deterministic tools

- **Synth (tool_2)**: two polyBLEP oscillators, white noise, a Cytomic SVF filter (lowpass/highpass/bandpass) with key tracking and an envelope, two ADSRs, an LFO (pitch/cutoff/amp), tanh drive, a feedback delay, and a small Schroeder/Freeverb-style reverb. Noise uses a seeded PRNG, so renders are reproducible and cacheable by hash.
- **Features (tool_3)**: STFT with 1024-sample frames and hop 256. Measures: magnitude-weighted spectral centroid (brightness), share of energy below 400 Hz (warmth), 10–90% RMS rise time (attack), time from peak to −30 dB (release/tail), spectral flatness (noisiness), and a mix of frame-to-frame centroid change and RMS variation (movement). Thresholds and scalings are my own calibration against the preset library.
- The PNG encoder and the FFT are hand-written, so there are no native or audio dependencies.

## 5. Stack, state, persistence

- Vite + React 19 + TypeScript frontend; Express 5 backend run with `tsx`; shared TS module for types and the DSL. No other runtime libraries.
- In dev, one process serves both (Vite in middleware mode). `PORT` defaults to 5173.
- The **browser orchestrates** each process by calling one endpoint per transformation, so every step has its own loading and error state in a step tracker.
- Rendered media is cached in server memory by patch hash. The browser stores rounds in localStorage and re-renders them on reload, which is deterministic.
- **Versions**: every finished round (r3, r4, r5, r6, r7, r8, r9) is kept in a version list with play, A/B compare against the current version, and restore. r10–r13 are cleared when a loop closes, because the design's final state does not contain them.

## 6. Layout, styling, interaction

- Dark "studio" theme with orange and violet accents. Three columns: left for the request (r1) and spec editor (r3); centre for the step tracker, current sound (phrases, spectrogram, player, optional A/B), patch view and versions; right for the reference panel (process 3). Below 1100 px the columns stack.
- **Process 1 trigger**: a "Design sound" button or Cmd/Ctrl+Enter. Example request chips are provided.
- **Process 2 trigger**: "Regenerate from spec". It is enabled only when the draft spec differs from the current one. Changed fields are highlighted, sliders show the previous value, and there is a Reset button.
- **Process 3**: clicking a style button (r10) immediately generates the reference, then evaluates and composes suggestions. Ticking a suggestion writes its value into the draft spec, where the user can fine-tune it before pressing "Regenerate with feedback". This is the human modify step.
- **Patch view**: highlighted DSL. Values changed from the matched preset are marked, and hovering shows `before → after: reason`. A collapsible table lists the applied and rejected edits. There is a copy button.
- tool_1 rewrites the patch name and description comment so they say the patch is derived from the preset. This is an extra cosmetic detail that no design step required.
- App name "Patchwright" is invented.

## 7. Verification status

- `npm run typecheck`, `npm test` (5 tool tests) and `npm run build` pass.
- Process 1 and the process 3 reference/compare steps were run end to end against the real CLI through the HTTP API: expand → match → plan-edits → apply → render → reference → compare. All returned valid output.
- Process 2 and the "Regenerate with feedback" path use the same endpoints (`describe` plus the shared tail), but I did not click through them in a browser. The UI was checked only by typechecking, bundling, and confirming that the dev server serves it. No browser walkthrough was done.

## 8. Did the design remind me of a published system?

Somewhat, but not confidently. The pattern of describing a sound in language, retrieving a synthesizer preset from a
library, adjusting parameters with an LLM, rendering it, and comparing against generated reference audio reminded me
of research on **language-driven synthesizer sound design / preset retrieval**. The closest I recall is
**SynthScribe** (multimodal retrieval and exploration of synthesizer sounds), plus a general family of
"LLM writes synth parameters" demos. The audio-generating `model_3` suggests a text-to-audio model such as
AudioLDM/MusicGen used to produce example sounds. I cannot pin the design to one specific paper, and I did not look anything up.

Choices that came from that background knowledge rather than from the design:
- reading the whole system as **synthesizer sound design**, with r2\* as presets and r7 as a patch
- treating `model_2 match` as **preset retrieval**. A real system would probably use audio–text embeddings such as CLAP; I used an id-constrained LLM ranker because no embedding model is available.
- reading `model_3 generate → audio` as a **text-to-audio model producing a reference example**, and `tool_3 evaluate` as **audio-feature comparison** (centroid, envelope, flatness). These are standard MIR features I know, not anything the design names.
- the spec scales (brightness, warmth, attack, release, movement, noisiness), which are common timbre descriptors in synth sound-design literature.

The DSL, the prompts, the reference styles in r10, the suggestion format, the UI, and the versioning are my own choices.
