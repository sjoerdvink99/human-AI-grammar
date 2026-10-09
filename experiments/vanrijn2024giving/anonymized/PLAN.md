# PLAN — implementing "System X" (design.json)

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Only the nine expressions constrain the system. The plan below infers one coherent application from
the types, roles, actors and connections, and takes the recommended default for every open choice
(the experiment instructions say not to wait for confirmation).

## Inferred purpose

A **cross-modal collection studio**: a collection of items, each with an image (r1), a caption text
(r2) and a metadata record (r3), is *sonified* — image measurements (r4) are translated by a model into
music (r5), post-processed into finished sound clips (r6) that a curator accepts or rejects (r7) and
attaches to the collection. Images and sounds are then tagged with free labels (r8, r10) that are
reviewed and consolidated; a set of perceptual descriptors (r13) is chosen from these labels plus a
standard descriptor vocabulary (r12); people rate images and sounds on those descriptors (r14, r16),
ratings are aggregated (r15, r17) and summarised (r18); finally the collection can be searched by
example (process 8) or by a target perceptual profile (process 9).

## Stack (repository was empty)

- Single npm package, TypeScript everywhere.
- Frontend: React 18 + Vite, plain CSS, no UI library.
- Backend: Express (run with `tsx`), JSON-file persistence in `data/db.json`, files in `data/files/`.
- Model provider: the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed
  from env) behind a single function `callModel()` in `server/model.ts`.
- Audio: pure-TypeScript WAV synthesis and processing (no native deps).

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact visual* | item images (PNG/JPG/SVG) | `Item.image` — `shared/types.ts` |
| r2 | artifact language* | caption / description per item | `Item.caption` |
| r3 | artifact record* | metadata: title, creator, year, medium, style, keywords | `Item.record` (`ItemRecord`) |
| r4 | artifact numeric* | image feature vector: brightness, saturation, warmth, contrast, complexity, hue | `Features` |
| r5 | artifact audio* | raw rendered audio of the model's musical score | `RawAudio` (+ `Score`) |
| r6 | artifact audio* | processed sound clips (normalised, trimmed, faded) | `Sound` |
| r7 | selection record* | curator decision per sound: {itemId, soundId, decision} | `SoundSelection` |
| r8 | label language* | free tags per image | `LabelSet` (modality image) |
| r9 | evaluation record* | review per image tag: keep / rename / drop, note | `LabelReview` |
| r10 | label language* | free tags per sound | `LabelSet` (modality sound) |
| r11 | evaluation record* | review per sound tag | `LabelReview` |
| r12 | label language* | standard descriptor vocabulary (editable seed list) | `db.vocabulary` |
| r13 | selection language* | descriptors chosen as rating scales | `db.descriptors` |
| r14 | evaluation tabular | one rating session for images (item × descriptor, 1–7) | `RatingSession` |
| r15 | evaluation tabular | aggregated image ratings (mean, sd, n per item × descriptor) | `AggregateTable` |
| r16 | evaluation tabular | one rating session for sounds | `RatingSession` |
| r17 | evaluation tabular | aggregated sound ratings | `AggregateTable` |
| r18 | artifact numeric | descriptor profile summary: min/mean/max per descriptor | `ProfileSummary` |
| r19 | selection record | the chosen query item {itemId} | client state |
| r20 | artifact record* | matched records | `MatchResult.record` |
| r21 | evaluation numeric* | similarity scores | `MatchResult.score` |
| r22 | instruction numeric | target descriptor values (sliders) | client state `target` |
| r23 | artifact record* | records matching the target profile | `MatchResult.record` |
| r24 | evaluation numeric* | profile-match scores | `MatchResult.score` |

## Transformations

| process | step | actor op | implementation | file |
| --- | --- | --- | --- | --- |
| 1 | r1+r2+r3 → r4 | tool_1 translate | `extractImageFeatures()` (canvas pixel statistics) | `src/tools/tool1_translate.ts` |
| 1 | → r5 | model translate ~ | `translateToMusic()` → `callModel()` returns a score; `renderScore()` renders WAV | `server/processes/p1_sonify.ts`, `server/audio/synth.ts` |
| 1 | r5 → r6 | tool_1 modify | `processAudio()` normalise, trim, fade | `server/tools/tool1_modify.ts` |
| 1 | r6 → r7 | human select | keep/discard buttons on each candidate clip | `src/views/P1Sonify.tsx` |
| 1 | r7 → collection | tool_2 compose | `composeSelections()` attaches kept clips to items (loop back) | `server/tools/tool2.ts` |
| 2/3 | → r8/r10 | human assign | tag editor per image / per sound | `src/views/LabelView.tsx` |
| 2/3 | → r9/r11 | human evaluate | tag review table (keep / rename / drop + note) | `LabelView.tsx` |
| 2/3 | → r8_2/r10_2 | human assign | per-item draft labels with the review applied, editable | `LabelView.tsx` |
| 2/3 | → r8_1/r10_1 | tool_2 modify | `consolidateLabels()` normalise, dedupe, commit (loop) | `server/tools/tool2.ts` |
| 4 | r8+r10+r12 → r13 | human select | descriptor picker grouped by source | `src/views/P4Descriptors.tsx` |
| 5/6 | → r14/r16 | human evaluate | rating grid (1–7) per item × descriptor | `src/views/RatingView.tsx` |
| 5/6 | → r15/r17 | tool_2 compose | `aggregateRatings()` | `server/tools/tool2.ts` |
| 7 | r15 → r18 | tool_3 extract | `extractProfile()` | `server/tools/tool3.ts` |
| 8 | → r19 | human select | click an image in the gallery | `src/views/P8Similar.tsx` |
| 8 | → r20+r21 | tool_3 match | `matchByRecord()` | `server/tools/tool3.ts` |
| 9 | → r22 | human specify | descriptor sliders bounded by r18 | `src/views/P9Profile.tsx` |
| 9 | → r23+r24 | tool_3 match | `matchByProfile()` over r15 rows | `server/tools/tool3.ts` |

## Images

The design lists none.

## Open choices and defaults taken

- Model provider: Claude Code CLI behind `callModel()`.
- Model cannot emit audio: the model emits a symbolic score (validated JSON), which the model step
  renders deterministically into r5. This is the only way to give the `[model translate]` step audio
  output without an audio model; the design difference is noted.
- Persistence: JSON file. Layout: one page, tabs per process (numbered). Seed collection of 8
  procedurally drawn abstract images so the app works out of the box; users can upload more.
- No steps added beyond the design.
