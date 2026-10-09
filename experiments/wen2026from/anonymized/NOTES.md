# NOTES: decisions the design did not determine

The design is fully abstract. It has the name "System X", no goal, no descriptions (system or process), no
representation descriptions, no references and no images. Identifiers are opaque (`r1`…`r18`). Only the roles, media,
actors, operations and flow are fixed. **Everything about what the content is was my choice.**

## Overall interpretation
- **Domain.** An illustrated musical scene maker with a hum-along duet studio ("Scene Song Studio"). The medium sequence
  (language Q&A → record → language + record → categorical → visual → audio → multimodal, then an audio-in/audio-out
  loop) suggested a creative pipeline that ends in a picture with sound.
- **r1** is the user's scene idea. **r2/r4/r6** are follow-up questions from model_1, one per step. **r3/r5/r7** are the user's
  answers. Because r3 stays in the state while r2 drops out, I treat r3/r5/r7 as an *accumulating Q/A transcript* that carries
  the questions as context. The questions focus on (1) who and where, (2) mood, time of day and colours, (3) the feel of the music.
- **r8** is a scene brief `{title, setting, characters[], mood, time_of_day, palette[#hex], story}`.
- **r9** is a picture description paragraph (80–150 words). It is an "instruction" because it instructs the illustrator model.
- **r10** is a music brief `{tempo_bpm 50–180, key, mode major|minor, time_signature 4/4|3/4|6/8, bars 4–16, mood, dynamics, style_notes}`.
- **r11** is the instrument, one value from a fixed set `piano, marimba, flute, strings, bell, synth`. The set is enforced in code (`validateInstrument`, up to 3 attempts).
  model_4 is treated as a classifier (non-generative, as the design has no `~`).
- **r12** is SVG. No image model is available, so model_5 writes vector code. The SVG is validated: it needs a viewBox, and
  scripts, event handlers, foreignObject and external references are rejected.
- **r13** is an 800-px-wide PNG rasterised with `@resvg/resvg-js` (tool_1 translate).
- **r14** is audio. No audio model is available, so model_6 writes a JSON score (melody + bass, note names with beat lengths),
  and the same step renders it to PCM with an additive-synthesis timbre for r11. The score is validated: note ranges are checked,
  and each voice must add up to the expected number of beats (±15%). model_6 is given r13 through the CLI's `Read` tool limited to the
  run directory, so r13, which is in its input state, is really available to it.
- **r15** is the same audio normalised to a −1 dBFS peak, faded in and out, and encoded as 22.05 kHz mono 16-bit WAV (tool_1 translate).
- **r16** is a scene card: `r16.json` (title, image, audio, instrument) plus a self-contained downloadable HTML file with the PNG
  and WAV embedded as base64. The title comes from r8, which is not in the state just before compose. That is a small liberty,
  used for display only.
- **r17** is a microphone recording. **tool_2 generate** tracks pitch by autocorrelation (70–1000 Hz, RMS gate 0.02,
  5-frame median filter, notes rounded to semitones, notes shorter than 80 ms dropped), resynthesises the notes with r16's instrument, and mixes
  them over r16's audio at 0.55 gain, giving **r18**. tool_2 uses only what is in r16 (instrument and audio). It does not snap notes to the key, because the key is not in r16.
- **Loop.** "Record again" starts a new r17. Every take (r17 and r18) is kept in a list, newest first, so the user can compare them.

## Triggers and flow
- Process 1 starts when the user submits r1. Each question appears after the previous answer. After the third answer, a
  "Build my scene" button runs P1.7–P1.15 automatically, in order. Each step's output is shown as it arrives.
- Process 2 opens automatically when r16 exists. The theme plays quietly during recording so the user can sing along.

## Generative-output handling (`~`)
- Each model step is validated, and on failure it is retried once with the validation error added to the prompt (`callValidated`).
- Questions can be regenerated ("↻ Different question") before the user answers. That answer is the human review step.
- Pipeline steps show a waiting, generating or working, done, or failed status. A failed step offers "Retry from here".
  After the pipeline finishes, each model step has a ↻ button that reruns it and everything after it. The rerun uses a new run
  directory so older files stay intact. When a regenerate starts at r14 or later, it restarts from r12, because the tool steps read files from the run directory.
  This recomputes the picture too, which is a simplification.
- There is no token streaming. The CLI returns whole results, so each step shows a loading state instead.

## Model prompts and configuration
- Each role (model_1…model_6) has its own system prompt (`SYSTEM` in `server/process1.js`): collaborator, art director,
  film composer, orchestration classifier, vector illustrator, melodist. model_1 uses one system prompt with separate prompts
  for generate and compose.
- The CLI runs with `--tools ""`. model_6 is the exception, with `--tools Read --allowedTools Read --add-dir <runDir>`. The default CLI model is used, and `CLAUDE_MODEL` overrides it.
  Timeout is 240 s.
- Prompts ask for JSON only. The parser removes code fences and takes the outermost `{…}`.

## Stack, data, UI
- Node 20 and Express 5. The frontend is vanilla HTML, CSS and ES modules with no build step. Tests use `node:test` with a mock model (`MOCK_MODEL=1`).
  There is no TypeScript, so the "type check" is `node --check` plus runtime validators.
- State is in browser memory, named after the identifiers. Files are stored in `data/runs/<uuid>/` as `r12.svg, r13.png, r14.f32,
  r15.wav, r16.json, r16.html, r17_N.wav, r18_N.wav`. There is no database and no accounts.
- Browser recordings are converted to 22.05 kHz mono WAV on the client (decodeAudioData, then OfflineAudioContext), so the
  server needs no ffmpeg.
- Layout: a warm off-white page. On the left is the conversation (chat bubbles, `rN` tags on each item). On the right is the pipeline as a
  vertical timeline with a coloured left border for status. The record steps (r8, r10) show as definition lists with palette swatches, r11 as
  chips with the chosen one highlighted, and r14 as a small piano-roll canvas. Below that is a full-width scene card and the duet studio. Single
  column under 900 px. Accent colour is #e0703a.

## Verification
- `npm test`: 4 tests pass (r11 enforcement, score validation, pitch tracking, and both processes end to end with a mock model).
- A real end-to-end run against the Claude CLI over HTTP completed every step. It produced a correct lighthouse illustration, a 22.5 s strings theme
  in F major 6/8, and a scene card. Two duet takes over HTTP with a synthetic WAV recording also worked.
  Typical latencies: questions about 4–7 s, SVG about 43 s, score about 16 s.
- Not verified: clicking through the browser UI and recording from a real microphone. I tested the server and pipeline
  directly, not with browser automation.

## Did the design remind me of a published system?
Not strongly, and I did not identify it as any specific system. The shape is: several rounds of model question and human answer,
a composed record, then an expansion into separate visual and audio instructions with a categorical choice, image and
audio generation, conversion, and composition into a multimodal artifact, followed by an audio-input loop. That shape loosely resembles
research systems that generate multimodal content (for example, AI-generated picture books or story videos with music,
or music-video generators that chain an LLM with text-to-image and text-to-music models). Process 2 (audio instruction →
tool generates audio → human re-specifies) reminded me generally of voice-driven interactive storytelling or children's
read-along systems. But I could not pin it to one paper.

Choices that came from that general background rather than from the design:
- Reading r12/r14 as image and music generation stages, and r11 as a style or instrument choice that shapes both.
- Treating the multi-round generate/specify start as a clarifying-question interview.
- Making the domain a creative "scene" with a theme tune. The children's-media feel of the UI (warm colours, "hum along") is
  my own taste and is not drawn from any specific system.
The duet mechanic for tool_2 (pitch tracking and resynthesis on the scene's instrument) is my own invention. I chose it to fit "a deterministic tool
generates audio from an audio instruction plus the multimodal artifact". The original system probably does something different there, such as
playing back pre-made narration or sound clips in response to speech.
