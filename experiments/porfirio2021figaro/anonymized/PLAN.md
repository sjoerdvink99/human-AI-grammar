# PLAN — "System X" implementation

The design has no goal, description, names, representation descriptions, references or images.
Everything below is inferred from the typed structure alone. Defaults were taken without waiting
for confirmation, as instructed.

## Interpretation

Reading the five processes as one application:

| Clue in the design | Inference |
| --- | --- |
| `r1 spatial` → `[tool translate]` → `r2 visual` | a spatial layout (floor plan) is rendered into an image |
| human specifies `r3 spatial*` + `r4 numeric` + `r5 audio*` on top of r1+r2 | the author places points on the plan, sets a number (trigger radius), and attaches audio recordings |
| `[tool_2 extract]` r3+r4 → `r6 spatial*` | geometry: points + radius → trigger zones |
| `[tool_1 assign]` → `r7 label categorical*` | each zone gets the room it lies in |
| `[tool_3 translate]` `r5 audio*` → `r8 language*` | speech-to-text of each recording |
| `[model assign]` → `r9 label categorical*` | a model classifies each transcript into a content category |
| `[tool_1 compose]` → `r10 tabular*` | one table per room: zones, room, transcript, category |
| process 3: tool selects `r11 selection language*`, human assigns `r9_2`, tool modifies `r10_2` | automatic flagging of suspicious transcript spans, human review/correction of categories, tables updated |
| process 4: `r10_2` → `r12 formal*` → `r13 graph` | each table is compiled into trigger rules; the rules are composed into a tour graph |
| process 5: `r13` → `r14 formal` → `[tool_5 execute]` → `r15 spatial` + `r16 audio*` | the graph is compiled to a runnable script; executing it simulates a listener walking the plan, producing a trajectory and spatialised audio |

**Application:** *Audio-tour authoring for a floor plan* — an author places location-triggered audio
clips on a building plan, the system transcribes and categorises them, the author reviews the
categories, and the tour is compiled into rules, a graph and a script that can be simulated
with spatial audio.

## Stack (repository was empty)

- Vite + React + TypeScript frontend (`src/`)
- Express + TypeScript backend run with `tsx` (`server/`)
- Deterministic tools in `shared/tools/` (pure TS, unit-tested with Vitest)
- Model provider: Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` unset) behind `callModel()` in `server/model.ts`
- Persistence: one JSON project file + audio files in `data/`

## Representations

| id | type (shared/types.ts) | contents | where |
| --- | --- | --- | --- |
| r1 | `FloorPlan` | width/height, rooms (name, convex polygon), doors (point + 2 room ids) | `shared/types.ts`, sample in `shared/samplePlan.ts` |
| r2 | `PlanImage` (SVG string) | rendered plan | `shared/tools/tool1_core.ts` |
| r3 | `Anchor[]` | clicked points (x, y) | `src/components/Process2Author.tsx` |
| r4 | `number` | trigger radius in plan units | slider in Process2Author |
| r5 | `Clip[]` | one recorded/uploaded audio file per anchor | `server/index.ts` stores files |
| r6 | `Zone[]` | circle(anchor, radius) ∩ room polygon | `shared/tools/tool2_extract.ts` |
| r7 | `ZoneRoomLabel[]` | room name (fixed set = room names + "Outside") | `tool1_core.assignRooms` |
| r8 | `Transcript[]` | text per clip | `server/tool3_transcribe.ts` |
| r9 | `ContentLabel[]` (versions 1 and 2 kept) | category ∈ {welcome, exhibit, directions, safety, ambient} + confidence + rationale | `server/model.ts` / Process3Review |
| r10 | `RoomTable[]` (versions 1 and 2 kept) | one table per room | `tool1_core.composeTables` / `modifyTables` |
| r11 | `SpanSelection[]` | flagged transcript spans with reason | `tool1_core.selectSpans` |
| r12 | `RuleSet[]` | rule DSL text per room | `shared/tools/tool4_compiler.ts` |
| r13 | `TourGraph` | nodes = zones, edges = tour order / same-room | `tool4_compiler.composeGraph` |
| r14 | `Program` | step script (`MOVE`, `ENTER`, `PLAY`) | `tool1_core.translateGraph` |
| r15 | `Trajectory` | timed listener positions | `src/tool5_runtime.ts` |
| r16 | `RenderedAudio[]` | spatialised WAV per triggered clip | `src/tool5_runtime.ts` |

## Transformations

| process | step | actor/op | implementation |
| --- | --- | --- | --- |
| 1 | r1 → r2 | tool_1 translate | `renderPlanSvg()` in tool1_core.ts, `POST /api/p1/translate` |
| 2 | r1+r2 → r3,r4,r5 | human specify | click on plan, radius slider, record/upload per anchor (Process2Author.tsx) |
| 2 | → r6 | tool_2 extract | `extractZones()` tool2_extract.ts, `POST /api/p2/extract` |
| 2 | → r7 | tool_1 assign | `assignRooms()`, `POST /api/p2/assign` |
| 2 | → r8 | tool_3 translate | `transcribe()` server/tool3_transcribe.ts, `POST /api/p2/transcribe` |
| 2 | → r9 | model assign | `classifyTranscripts()` server/model.ts, `POST /api/p2/classify` |
| 2 | → r10_1 | tool_1 compose | `composeTables()`, `POST /api/p2/compose` |
| 3 | → r11 | tool_1 select | `selectSpans()`, `POST /api/p3/select` |
| 3 | → r9_2 | human assign | category buttons in Process3Review.tsx, `POST /api/p3/assign` |
| 3 | → r10_2 | tool_1 modify | `modifyTables()`, `POST /api/p3/modify` |
| 4 | → r12 | tool_4 translate | `translateTables()`, `POST /api/p4/translate` |
| 4 | → r13 | tool_4 compose | `composeGraph()`, `POST /api/p4/compose` |
| 5 | → r14 | tool_1 translate | `translateGraph()`, `POST /api/p5/translate` |
| 5 | → r15+r16 | tool_5 execute | `executeProgram()` in browser (Web Audio OfflineAudioContext) |

## Open choices and defaults taken

- Layout: one page, five numbered tabs (one per process), plan view on the left where relevant.
- Input plan: bundled sample museum plan; JSON upload for custom plans (convex rooms).
- Speech-to-text (tool_3): whisper CLI if `WHISPER_CMD` is set, else the browser's live speech recognition captured while recording; otherwise empty transcript (reported).
- Model categories: fixed set of five, enforced by validation, not just the prompt.
- Execution happens in the browser because it needs the Web Audio API.
