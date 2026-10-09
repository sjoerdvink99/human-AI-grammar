# Plan — System X (collaborative two-character visual storytelling)

Design: `design.json` (11 processes, no references, no images).
Plan auto-confirmed per experiment instructions: the recommended default is taken for every open choice.

## Stack (empty repo → minimal stack)

- Frontend: Vite + React + TypeScript (`src/`), SVG stage for the two character symbols.
- Backend: Express in TypeScript run with `tsx` (`server/`).
- Shared deterministic tools: `shared/` (action vocabulary, translate, match, compose, resample, playback).
- Every model step: `callModel()` in `server/model.ts`, spawning `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment, no tools, a per-operation system prompt. Swappable provider.
- Tests: Vitest for `shared/` tools and server validators. Persistence: browser `localStorage`.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| setting | `Setting` record | title, scene description, two characters {id A/B, name, description, color} | shared/types.ts |
| portraits | `Portrait[]` | one SVG image per character (data URL) | shared/types.ts |
| user_motion | `Partial<Record<CharId, Track>>` | frames (10 fps) of normalized x,y for each symbol the user dragged | shared/types.ts |
| action_embedding | `ActionVector` (number[12]) | non-negative weights over the shared action vocabulary, sum 1 | shared/actions.ts |
| active_character | `CharId` ('A' \| 'B') | initiator of the action | shared/types.ts |
| proactive_motion | `Track` | generated track for the active character | shared/types.ts |
| reactive_motion | `Track` | generated track for the other character | shared/types.ts |
| scene_motion | `SceneMotion` {A: Track, B: Track} | recorded motion of a segment (kept per timeline segment) | shared/types.ts |
| soft_prompt | `SoftPrompt` number[] + labels | action vector projected to an LM "input space" (sharpened, top-k action tokens with weights) | shared/tools.ts |
| narration_prompt | `NarrationPrompt` | story context text + soft prompt vector + active character | shared/tools.ts |
| motion_sentence | string on `Segment.sentence` | sentence for a recorded segment | shared/types.ts |
| direction | string | user's direction for the next sentence | src/components/NextSentencePanel.tsx |
| sentence_prompt | string | setting + previous story + direction | shared/tools.ts |
| story_sentence | string | sentence written before motion exists | src/App.tsx state |
| sentence_embedding | `ActionVector` | model_5 embedding of the sentence in the action space | server/prompts.ts |
| nearest_actions | `{name, vector, similarity}[]` | top-k known action vectors from the action library | shared/actions.ts |
| generated_motion | `SceneMotion` | both tracks generated from the sentence | src/pipelines.ts |
| combined_motion | `SceneMotion` | user-controlled tracks merged with generated ones | src/pipelines.ts |
| regenerated_sentence | string | replacement sentence for a segment | src/pipelines.ts |
| playback | animation state | frame cursor over all segments + aligned caption | src/components/Stage.tsx, src/App.tsx |

## Transformations (process order)

| process | step | function / component | file |
| --- | --- | --- | --- |
| 1 | model_6 expand | `POST /api/setting/expand` → `expandSetting` | server/prompts.ts |
| 2 | model_7 generate | `POST /api/portraits` → `generatePortrait` (SVG) | server/prompts.ts |
| 3 | human generate | drag symbols on stage (record mode) | src/components/Stage.tsx |
| 3,4,10 | model_1 extract | `POST /api/motion/extract` | server/prompts.ts |
| 3,4,10 | model_2 assign | `POST /api/motion/active` | server/prompts.ts |
| 3,6,7 | model_3 generate | `POST /api/motion/proactive` | server/prompts.ts |
| 3,6,7 | model_4 generate | `POST /api/motion/reactive` | server/prompts.ts |
| 3,6,7 | tool compose | `composeMotion` | shared/tools.ts |
| 4,10 | tool translate | `toSoftPrompt` | shared/tools.ts |
| 4,10 | tool compose | `composeNarrationPrompt` | shared/tools.ts |
| 4,10 | model_6 generate | `POST /api/narrate` | server/prompts.ts |
| 5 | tool compose | `composeSentencePrompt` | shared/tools.ts |
| 5 | model_6 generate | `POST /api/sentence/generate` | server/prompts.ts |
| 6 | model_5 translate | `POST /api/sentence/embed` | server/prompts.ts |
| 6 | tool match | `matchActions` | shared/actions.ts |
| 6 | tool compose | `blendActions` | shared/actions.ts |
| 6 | model_6 assign | `POST /api/sentence/active` | server/prompts.ts |
| 7 | human generate | drag symbols while a sentence is pending | src/components/Stage.tsx |
| 8 | human modify | timeline textbox | src/components/Timeline.tsx |
| 9 | human modify | revise mode: scrub to frame, drag to overwrite | src/components/Stage.tsx, src/App.tsx |
| 10 | human modify | delete sentence → regenerate | src/components/Timeline.tsx |
| 11 | tool execute | `playFrames` / Play button | src/App.tsx |

Process orchestration (which steps run in which order) lives in `src/pipelines.ts`.

## Triggers

- P1/P2: buttons on the Setting page.
- P3: user drags symbol(s) on the stage in "Record" mode → take panel → "Complete with AI".
- P4: automatic as soon as a P3 segment is committed (motion segment completed).
- P5: "Write next sentence" with a direction.
- P6: automatic when P5 yields a sentence, or when the user writes one and clicks "Use sentence".
- P7: "Act it out myself" on a pending sentence (needs P6's action + active character).
- P8: edit timeline textbox. P9: Revise mode. P10: delete sentence (✕) then "Regenerate". P11: Play.

## Images

None in the design.

## Open choices and defaults taken

- Model provider: Claude Code CLI, model alias `haiku` by default (`CLAUDE_MODEL` env overrides) for interactive latency.
- Non-language models (model_1–5, 7) are emulated by the same CLI with operation-specific prompts and validated JSON outputs;
  the text-to-image model produces SVG portraits.
- Persistence: localStorage. Layout: two pages (Setting, Playground) with stage left, panels right, timeline below.
