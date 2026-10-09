# PLAN — System X ("Figure Narrator")

The design has no goal, descriptions, representation descriptions, references or images. Only the
types are given. The plan therefore has to read meaning into the identifiers. The reading below
is my recommended default; I adopted it without waiting for confirmation, as the experiment instructs.

**Interpretation.** A user brings a **figure** (r1, an image such as a chart or diagram) and the
**narration** that explains it (r2). Models pull out the figure's elements (r3), split the narration
into spoken segments (r5), suggest a visual emphasis effect for each element (r4), and place each
segment on the figure (r6 crops, r7 boxes). Tools link segments to elements (r8) and compose a
scene graph (r9). The human then refines everything and exports a **narrated, animated
presentation** (r12: image + animation + captions + speech).

## Stack (empty repo)

- Node 20 with **no dependencies**: the `node:http` server, ES modules, and `node:test` for tests.
- Vanilla JS front end (ES modules, no build step). `shared/` is imported by both browser and tests.
- All model steps go through one function, `callModel()` in `server/llm.mjs`. It runs
  `claude -p --output-format json --allowedTools Read` with `CLAUDECODE` removed from the
  environment. Swap the provider there.

## Representations

| id | type (in code) | contents | file |
|---|---|---|---|
| r1 figure | `{dataUrl,name,width,height,figureId}` | uploaded image | public/app.js (`state.figure`) |
| r2 narration | `string` | narration text | `state.narration` |
| r3 entities* | `{id,name,kind,description,value,aliases[]}[]` | figure elements (marks, axes, labels, objects…) | `state.entities` (+ `entitiesOriginal` = r3_1) |
| r4 suggestedEffects* | `{entityId,effect,reason}[]`, rendered as preview thumbnails | model_2's emphasis effect per element | `state.suggestedEffects` |
| r5 segments* | `{id,text}[]` | speakable narration segments | `state.segments` |
| r6 regionCrops* | `{segmentId,dataUrl}[]` | image crops of the region each segment talks about | `state.regionCrops` |
| r7 regions* | `{segmentId,box:{x,y,w,h}}[]` (0–1 normalized) | where each segment points on the figure | `state.regions` |
| r8 links* | `{id,segmentId,entityId,phrase,score}[]` | segment↔element links | `state.links` |
| r9 sceneGraph | `{nodes[],edges[]}` | scene nodes (ordered) + entity nodes, `next` and `mentions` edges | `state.sceneGraph` |
| r10 entityEffects* | `{entityId: effectId}` chosen from preview gallery | human's effect choice per element | `state.entityEffects` |
| r11 sceneFramings* | `{segmentId: framingId}` chosen from preview gallery | camera framing per scene | `state.sceneFramings` |
| r12 presentation | self-contained HTML player (image + canvas animation + captions + Web Speech) | final output | `shared/tools.mjs` `translate()` |

## Transformations

| process | actor op | function | file |
|---|---|---|---|
| P1 | model_1 extract~ (r1+r2 → r3) | `extractEntities` | server/models.mjs |
| P1 | model_2 select (→ r4) | `selectEffects` | server/models.mjs |
| P2 | model_1 extract~ (r1+r2 → r5) | `extractSegments` | server/models.mjs |
| P2 | model_3 extract (→ r6 + r7) | `groundSegments` (boxes) + `cropRegions` (crops) | server/models.mjs, public/app.js |
| P3 | tool_1 match (r3+r5 → r8) | `match` | shared/tools.mjs |
| P3 | tool_2 compose (→ r9_1) | `compose` | shared/tools.mjs |
| P4 | human modify r3→r3_2 | entity table editor | public/app.js `renderEntities` |
| P4 | human select r10 | effect gallery | `renderEffects` |
| P4 | human modify r5→r5_2, r8→r8_2 | segment + link editor | `renderSegments` |
| P4 | human select r11 | framing gallery | `renderFramings` |
| P4 | human modify r7→r7_2 | draggable boxes on the figure canvas | `renderRegions` |
| P4 | tool_2 compose (→ r9_2) | `compose` with effects, framings, regions | shared/tools.mjs |
| P4 | human modify r9→r9_3 | scene timeline + node-link view editor | `renderGraph` |
| P4 | tool_3 translate (→ r12) | `translate` | shared/tools.mjs |

Triggers: **Analyze** runs P1 and P2 in parallel. P3 starts as soon as both finish. P4 is the
workspace below, worked through in order. Generative steps (~) show loading states, offer
**Regenerate**, and validate their output. Every model output is shown for review before the
human continues.

## Images
The design has none.

## Open choices (defaults taken)
- Provider: local Claude Code CLI. Persistence: localStorage (best effort). Layout: the figure is
  sticky on the left and the step panels are on the right. Output format: a downloadable
  standalone HTML player plus an in-app preview.
