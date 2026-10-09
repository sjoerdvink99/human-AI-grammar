# PLAN — System X

The design gives only the structure: 11 processes, opaque identifiers (`r1`…`r20`), no goal, no descriptions,
no representation notes, no references, no images. Each identifier needs a meaning, and I picked one
consistent domain that fits every role/medium/operation:

**A floor-plan co-design studio.** A design brief (record) drives everything. A human sketches a footprint
(spatial). Models extract features (numeric), classify the layout typology (categorical), zone rooms
(spatial), and place furniture and doors (spatial). A tool composes these into a floor plan. A general LLM writes
the brief expansion, the design narratives and the plan descriptions. Text programs are matched against a precedent
library by feature vectors. The plan and its description can be exported as a report.

(Per the experiment instructions this plan was not confirmed with the user. I took my own recommended defaults.)

## Stack (empty repo → minimal)
- Node 20, Express backend (`server/`), plain ES-module frontend with no build step (`public/`), SVG for all spatial/visual output.
- All model steps go through one function `callModel(role, prompt, schema)` in `server/model.js`. It runs
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment, so the provider can be swapped there.
- Tests: `node --test` on the deterministic tool steps and the validators.
- Persistence: in-memory on the client, with versions kept per identifier (history list). Optional save/load as JSON.

## Representations
| id | role / medium | contents (inferred) | file |
|---|---|---|---|
| r1 brief | instruction record | `{title, occupants, siteWidth, siteDepth, rooms[], style, budget, notes}` | `server/schemas.js`, `public/app.js` |
| r2 moodImages | artifact visual * | 3–4 SVG mood/inspiration images, each `{title, svg}` | `server/processes.js` |
| r3 footprint | artifact spatial | polygon `[{x,y}]` in metres, drawn by the human | `public/canvas.js` |
| r4 features | artifact numeric | fixed vector `{area, aspectRatio, compactness, corners, openness, privacy, rooms}` | `server/schemas.js` |
| r5 typology | label categorical | one of `linear, L-shaped, courtyard, compact, open-plan, split-wing` | `server/schemas.js` |
| r6 rooms | artifact spatial | rectangles `{name, type, x, y, w, h}` | `server/schemas.js` |
| r7 furnishing | artifact spatial | furniture/door items `{kind, x, y, w, h, room}` | `server/schemas.js` |
| r8 plan | artifact spatial | composed plan `{footprint, rooms, items}` (main artifact, editable) | `server/tools.js` |
| r9 targets | instruction numeric | typology → numeric targets (circulation %, public/private split, daylight) | `server/tools.js` |
| r10 describePrompt | instruction multimodal | plan SVG + targets + label + brief combined into one prompt | `server/tools.js` |
| r11 description | artifact language | prose description/rationale of the plan, editable | `public/app.js` |
| r12 idea | instruction language | free-text idea from the user | `public/app.js` |
| r13 programPrompt | instruction language | composed prompt (brief + idea) | `server/tools.js` |
| r14 program | artifact language | narrative spatial program written by the LLM | `public/app.js` |
| r15 programFeatures | artifact numeric | program text translated into the r4 feature space | `server/processes.js` |
| r16 matches | selection numeric * | top-k precedents with their feature vectors and distances | `server/tools.js`, `server/precedents.js` |
| r17 / r18 plan from program | artifact spatial | plan composed from program (P6) / program + sketch (P7) | `server/tools.js` |
| r19 description (regenerated) | artifact language | new description after discarding r11 | `public/app.js` |
| r20 report | artifact multimodal | downloadable HTML report: plan SVG + description + brief | `server/tools.js` |

## Transformations
| P | step | actor op | implementation |
|---|---|---|---|
| 1 | r1→r1_2 | model_6 expand ~ | `expandBrief` (POST /api/p1/expand); user accepts or discards the expanded version |
| 2 | r1→r2* | model_7 generate ~ | `generateMoodImages` (POST /api/p2/mood) gallery |
| 3 | →r3 | human generate | footprint drawing canvas (click to add points) |
| 3 | r3→r4 | model_1 extract | `extractFeatures` |
| 3 | →r5 | model_2 assign | `assignTypology` (classifier prompt) |
| 3 | →r6 | model_3 generate | `generateRooms` |
| 3 | →r7 | model_4 generate | `generateFurnishing` |
| 3 | →r8 | tool compose | `composePlan` |
| 4,10 | r8→r4→r5→r9→r10→r11 | model_1 extract, model_2 assign, tool translate, tool compose, model_6 generate ~ | `describePlan` pipeline |
| 5 | r1+r12→r13→r14 | tool compose, model_6 generate ~ | `composeProgramPrompt`, `writeProgram` |
| 6 | r14→r15→r16*→r4_2→r5_2→r6→r7→r17 | model_5 translate, tool match, tool compose, model_6 assign, model_3, model_4, tool compose | `planFromProgram` |
| 7 | human draws r3_2 with r14+r4_2+r5_2 → r6→r7→r18 | human generate, model_3, model_4, tool compose | `planFromProgramAndSketch` |
| 8 | r11→r11_2 | human modify | editable description textarea |
| 9 | r8→r8_2 | human modify | drag/resize rooms in plan view |
| 10 | discard r11, regenerate → r19 | human modify + P4 pipeline | "Discard & regenerate description" |
| 11 | r8+r11→r20 | tool execute | `buildReport` → download HTML |

## Open choices and defaults
- Model provider: Claude Code CLI. Small classifier/extractor roles (model_1, model_2, model_5) use `haiku`; the others use the CLI default. Override with env `MODEL_<ROLE>`.
- Layout: three columns. Left: brief + idea + program. Centre: canvas / plan. Right: features, typology, description, mood gallery.
- Plan versions (r8_1, r8_2, r17, r18) all live in a plan history strip. Clicking one makes it the current plan for P4/P8–P11.
- Generative steps show loading states and have a regenerate control. Outputs are validated against schemas in code and clamped to the footprint.
