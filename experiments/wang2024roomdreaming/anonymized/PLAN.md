# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Every identifier's content is therefore inferred from its role/medium and position in the flow.
Taken default (no confirmation requested per experiment instructions): **structure-preserving image
variation studio** — a user uploads a reference image; models extract its spatial structure (object
layout + coarse regions); the user writes a design brief, settings and keywords; a model expands the
brief into per-variation prompts; code composes final prompts; a model renders new images that keep
the extracted structure. The user picks a result they like, its keywords are merged back into the
keyword list, they edit the brief/settings and generate the next round.

## Stack

Empty repo → minimal stack: Node 20 + Express backend (`server/`), plain HTML/CSS/ES-module frontend
(`public/`), no build step. Every model call goes through one function `callModel()` in
`server/provider.js`, which shells out to `claude -p --output-format json` with `CLAUDECODE` removed
from the environment. Because the CLI cannot produce raster images, `model_4 generate` renders **SVG**
images (still `visual`). State is kept in memory per session and mirrored to `data/sessions/*.json`.

## Representations

| id | role · medium | inferred contents | code (type / state key) | file |
|---|---|---|---|---|
| r1 | artifact visual | the uploaded reference image | `referenceImage {path,url,width,height}` | server/state.js |
| r2 | artifact spatial | object layout: labelled bounding boxes, normalised 0–1 | `layout: [{label,x,y,w,h}]` | server/schemas.js |
| r3 | artifact spatial | coarse region map: labelled polygons (sky, wall, floor …) | `regions: [{label,points:[[x,y]…]}]` | server/schemas.js |
| r4 | instruction language | the user's design brief | `brief: string` | public/app.js form |
| r5 | instruction record | generation settings `{variations, style, palette, mood, structureStrength}` | `settings` | server/schemas.js |
| r6 | instruction language* | keyword list | `keywords: string[]` | public/app.js chips |
| r7 | instruction language* | one expanded description per variation (model_3) | `expansions: string[]` | server/pipeline.js |
| r8 | instruction language* | composed final prompts (tool) | `prompts: string[]` | server/pipeline.js |
| r9 | artifact visual* | generated images (SVG) | `images: [{id,svg,promptIndex}]` | server/pipeline.js |
| r10 | selection record | `{imageId, keywords: string[]}` – picked image + the keywords the user ticks from it | `selection` | public/app.js |

## Transformations

| process | step | actor op | function | file |
|---|---|---|---|---|
| 1 | r1 → r2 | model_1 extract | `extractLayout()` | server/pipeline.js |
| 1 | r1 → r3 | model_2 extract | `extractRegions()` | server/pipeline.js |
| 2 | r1..r6 → r7* | model_3 expand ~ | `expandBrief()` | server/pipeline.js |
| 2 | r7*+r4+r5+r6 → r8* | tool compose | `composePrompts()` (deterministic template) | server/pipeline.js |
| 2 | r2+r3+r8* → r9* | model_4 generate ~ | `generateImages()` | server/pipeline.js |
| 3 | r9* → r10 | human select | click image card + tick keyword chips | public/app.js |
| 3 | r10+r6 → r6_2 | tool expand | `mergeSelection()` (dedupe union) | server/pipeline.js |
| 3 | r4,r5 → r4_2,r5_2 | human modify | editable brief + settings form | public/app.js |
| 3 | → r7_2 → r8_2 → r9 | model_3 / tool / model_4 | same functions, new round; earlier rounds kept in history | server/pipeline.js |

Triggers (no descriptions given → defaults): Process 1 runs automatically on upload. Process 2 runs on
"Generate". Process 3: selecting an image + "Add to keywords" performs tool expand; editing brief/settings
then "Generate next round" closes the loop. Rounds are kept so users can compare them.

## Images
None in the design.

## Open choices (defaults taken)
- Provider: Claude Code CLI via `callModel()`; images as SVG.
- Persistence: in-memory + JSON file per session; uploads in `data/uploads/`.
- Layout: three columns — reference & structure (left), brief/settings/keywords (centre-left), results gallery + round history (right).
