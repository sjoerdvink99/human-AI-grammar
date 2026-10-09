# NOTES — decisions the design did not determine

The design has expressions only. It has no name beyond "System X", no goal, no descriptions (system or process), no
representation contents, no references, and no images. Almost everything about *what* the system is for was therefore
my decision. Only the step structure came from the design.

## Interpretation of the representations
| id | design type | my reading |
|---|---|---|
| r1 | artifact categorical* | a user-editable codebook of event categories (default: Phase change, Critical event, Handover, Coordination issue) |
| r2 | label record* | a timeline annotation `{id, time, category, note}` |
| r3 | artifact record* | an "episode" `{name, start label, end label, start, end, notes}` specified from two labels |
| r4 | artifact audio* | one aligned recording per participant; the file stem is the participant id |
| r5 | artifact tabular | windowed audio features `{t, participant, rms, speaking}`, with 0.5 s windows |
| r6 | artifact tabular | an indoor position log `time,participant,x,y` in metres |
| r7 → r8 | tabular → visual | speed per 2 s bin, shown as a line chart |
| r9 | artifact visual | a floor-plan image plus the room size in metres |
| r10 | artifact visual | the floor plan with position trails and dots where each person was speaking |
| r11 → r12 | tabular → visual | pairwise time within 1.5 m and "talking while close" time, shown as a circular node-link graph |
| r13 | artifact language* | timed utterances from speech-to-text |
| r14 | label categorical* | dialogue act from {question, instruction, information, acknowledgement, social, other} |
| r15 → r16 | tabular → visual | act counts per participant, shown as stacked bars |
| r17 | artifact visual | the session video (optional), synced to the playhead |
| r18 | selection record | a time window `{start, end, source}` |
| r8_2…r16_2 | visual | the same four views recomputed for the window, shown in a "Selected window" tab |
| r19 | artifact visual | a zoomed multi-track detail view of the window, with a transcript |
| r20 / r22 | selection record* | participants picked for comparison (whole session / window) |
| r21 / r23 | artifact visual* | a gallery of per-participant profile cards |
| r24 | selection record | a moment `{time, utteranceId?}` |
| r25 | artifact visual | a snapshot: everyone's position at that instant, the active speaker, and the utterance with its act |

Overall domain: analysis of a recorded team session in which each person wears a microphone and a position tag. The
sample is an emergency-care simulation.

## Triggers and flow (no process descriptions existed)
- P3 (tool_1) runs automatically whenever audio is uploaded.
- P4, P5 and P6, plus the tail of P7, are pure functions recomputed in the browser whenever their inputs change.
- P7's model steps run only when the user presses "Transcribe & classify speech", because they are slow and cost money.
- P8 runs when the user brushes the timeline (drag) or clicks a label marker, a label in the list, or an episode. A label selects the span from that label to the next label, or 30 s if there is no next label.
- P9 and P10 use one shared interaction: clicking a participant (line, trail, node, bar or legend chip) toggles them in the comparison of the active tab.
- P11: click an utterance (bar or transcript line) or any time point in the detail view.
- P8 lists r2 and r17 in its input state. r2 appears as markers you can click on the timeline and in the detail view. r17 is the video beside the timeline.
- The design gives r3 (episodes) no consumer. I also draw episodes as faint bands on the timeline, and clicking an episode in the sidebar list selects its window. That click is a P8 "human select" source, not a new step.

## Model steps
- One provider seam: `src/server/llm.ts` `callModel()`. It spawns `claude -p --output-format json --tools "" --append-system-prompt <system>`, sends the prompt on stdin, deletes `CLAUDECODE` from the environment, and reads `result`. `CLAUDE_MODEL` is optional.
- **model_1 translate (speech → text)**: the Claude CLI cannot accept audio, so this is a separate swappable provider in
  `models.ts` `transcribe()`. It uses the `whisper` CLI if installed. Otherwise it reads a sidecar transcript (JSON/SRT/VTT)
  uploaded with the audio. Whisper is not installed on this machine, so the verified path is the sidecar. The sample's
  sidecar transcripts are the exact script that was synthesised with macOS `say`. **Speech recognition is not actually
  performed in this build unless whisper is installed.** This is the largest deviation from the design's intent.
- **model_2 assign**: batches of 60 utterances in time order, each tagged with id, time and speaker. The system prompt defines
  the six acts and asks for `{"labels":[{"id","act"}]}`. Code validates every label against the fixed set. Missing or invalid
  ids are retried once, then set to `other` with `fallback: true`, and the UI reports how many fell back. The design marks
  neither model step with `~`, so I added no regeneration or review UI, only a busy indicator and a re-run button.
- I chose the dialogue-act set myself.

## Deterministic choices (tool_1, tool_2)
- WAV parsing is written by hand: PCM 8/16/24/32-bit and float32, downmixed to mono. The browser converts other audio formats to WAV with WebAudio.
- Voice activity detection uses an adaptive energy threshold: max(0.005, 3 × 10th percentile, 0.12 × 95th percentile), and a one-window gap between speech windows is bridged.
- Movement is measured as speed per 2 s bin. "Close" means within 1.5 m. Proximity time counts only timestamps where positions were sampled together, and gaps are capped at 5 s.
- The comparison card shows speaking seconds and share, distance, mean speed, closest partner, utterance count, and act mix.

## Stack, layout, styling
- Node 20, Express 5, multer and TypeScript (run with tsx); React 19 and Vite; hand-written SVG charts (no chart library); Vitest.
- Persistence is a single session in `data/session/state.json`, with the uploaded files beside it.
- Layout: a left sidebar holds Session data, Annotate (P1) and Episodes (P2). The main area has the timeline and video on top, then tabs for "Whole session" and "Selected window" with a 2×2 grid of views, then the comparison gallery, then selection detail and moment snapshot side by side.
- Styling: a light slate palette with a dark header. Each participant has a fixed colour from an 8-colour palette, and each dialogue act has a fixed colour.
- The sample data is generated by `scripts/make-sample.ts`: 4 participants, 180 s, 38 utterances, 2 Hz positions, and an SVG floor plan.

## Verification
- `npm run typecheck`, `npm test` (10 tests) and `npm run build` all pass.
- I walked through the API live: loading the sample, then P7 with a real Claude CLI call, which took about 8 s and gave 38/38 valid labels.
- A headless-browser walkthrough (Playwright, kept outside the repo) exercised P1, P2, P8, P9, P10 and P11 with no console errors. Every transformation is reachable.
- Not exercised: the whisper path (not installed) and video upload (no sample video).

## Did the design remind me of a published system?
The design names no references, and its shape is generic: audio → features, position log → movement and proximity, floor plan
composition, speech → transcript → coded labels, and linked views with brushing and drill-down. Together these reminded me of
**multimodal learning-analytics / teamwork-analytics dashboards for healthcare simulation**. One example is the line of work
from Monash University's CoTeachers / Martinez-Maldonado group on nursing simulation, which combines indoor positioning,
per-person microphones, and floor-plan "proxemics" visualisations. Another is "teamwork analytics" storytelling dashboards.
I cannot name one specific paper with confidence as the original.

Choices drawn from that recollection rather than from the design:
- reading r6 as **indoor positions** and r9 as a **floor plan**, and composing them into a trail/speech map (r10);
- reading r11/r12 as **proximity plus talking-while-close** shown as a network;
- choosing an **emergency-care simulation** for the sample, with roles such as leader, airway and medications;
- reading r1/r2 as **annotations of critical events or phases** by an educator or analyst, and r17 as the session **video**;
- treating model_2 as **coding utterances into communication categories**. The specific act set is mine.

The rest came from my general visual-analytics conventions, not from any specific system: the tabs, comparison cards,
moment snapshot, brushing interaction, and the episode records.
