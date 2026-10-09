# PLAN — System X

The design has no goal, description, representation descriptions, references or images. Only the
two expressions are given. The plan therefore has to infer one concrete domain that explains every
step. The chosen reading (recommended default; taken without waiting, per the experiment brief):

**Personalised outfit recommendation with virtual try-on.**
Process 1: the user browses an inspiration gallery of garments and selects the ones they like.
Process 2: the user uploads a full-body photo and picks a garment category. Model 1 turns the photo and the
liked garments into style vectors, model 2 judges which palette family suits the user, a tool matches a
catalog garment, four model extractions locate garment landmarks, the garment mask, the body pose and body
parts, a tool selects the source and target regions, a tool composes the try-on image, and the user rates it.

## Representations

| id | grammar type | contents (inferred) | file |
|---|---|---|---|
| r1 | artifact visual * | inspiration gallery: garment images (`gallery/`) | `server/store.js`, `public/app.js` (Taste tab) |
| r2 | artifact visual * | liked garments: subset of r1 chosen by the user, persisted | `data/state.json` → `likes` |
| r3 | artifact visual | user's full-body photo (upload or sample), normalised to PNG | `data/uploads/`, run.r3 |
| r4 | instruction categorical | garment category ∈ {top, outerwear, dress, bottom} | run.r4 |
| r5 | artifact visual * | shop catalog of garments with id, category, palette (palette computed from pixels) | `catalog/`, `server/store.js` |
| r6 | artifact numeric | style vector of r3: warmth, saturation, lightness, contrast, formality, pattern (0–1) | run.r6 |
| r7 | artifact numeric * | same vector for each liked garment in r2 | run.r7 |
| r8 | evaluation categorical | palette verdict ∈ {warm, cool, neutral, bright} (+ short rationale shown beside it) | run.r8 |
| r9 | artifact visual | catalog garment matched from r5 | run.r9 |
| r10 | artifact spatial | garment landmarks in r9: left/right anchor (shoulders or waistband), left/right hem, normalised | run.r10 |
| r11 | selection spatial | garment mask: polygon outlining the garment in r9 | run.r11 |
| r12 | artifact spatial | body pose keypoints in r3: neck, shoulders, hips, knees, ankles | run.r12 |
| r13 | artifact spatial | body-part boxes in r3: head, torso, arms, legs | run.r13 |
| r14 | selection spatial | source region: masked polygon + two anchor points + hem line in r9 | run.r14 |
| r15 | selection spatial | target region in r3: anchor points + hem line + clip box | run.r15 |
| r16 | artifact visual | composed try-on image | `data/results/` |
| r17 | evaluation categorical | user verdict ∈ {like, dislike} | run.r17, history |

## Transformations (process order)

| step | actor op | function | file |
|---|---|---|---|
| P1 | human_1 select | gallery grid with toggle cards → `PUT /api/likes` | `public/app.js` `renderTaste`, `server/index.js` |
| P2.1 | model_1 extract | `model1Extract(r3, r2)` → r6, r7 | `server/pipeline.js` |
| P2.2 | model_2 evaluate | `model2Evaluate(r3, r4, r6, r7)` → r8 | `server/pipeline.js` |
| P2.3 | tool_1 match | `tool1Match(r4, r8, r5)` → r9 | `server/tools.js` |
| P2.4 | model_2 extract | `model2Extract(r9)` → r10 | `server/pipeline.js` |
| P2.5 | model_3 extract | `model3Extract(r9, r10)` → r11 | `server/pipeline.js` |
| P2.6 | model_4 extract | `model4Extract(r3)` → r12 | `server/pipeline.js` |
| P2.7 | model_5 extract | `model5Extract(r3, r12)` → r13 | `server/pipeline.js` |
| P2.8 | tool_2 select | `tool2Select(r9, r10, r11, r12, r13)` → r14, r15 | `server/tools.js` |
| P2.9 | tool_3 compose | `tool3Compose(r3, r9, r14, r15)` → r16 | `server/tools.js` |
| P2.10 | human_2 evaluate | like / dislike buttons beside r16 → r17 | `public/app.js`, `POST /api/runs/:id/verdict` |

All model calls go through one function `callModel()` in `server/model.js` (Claude Code CLI,
`claude -p --output-format json`, CLAUDECODE removed). Each model role (model_1…model_5) has its own
system prompt/config in `server/model.js` `MODEL_ROLES`.

## Images
None listed in the design.

## Open choices and defaults taken
- Stack: Node 20 + Express, vanilla ES-module frontend (no build), sharp for imaging, zod for validation, node:test.
- Persistence: JSON files under `data/`.
- Content: synthetic SVG-rendered garments for r1/r5 and a sample mannequin photo for r3; user uploads allowed.
- Progress: run executes server-side as a job; UI polls and reveals each state as it completes.
- Layout: two tabs (Taste, Try on) + Catalog tab for viewing/uploading r5.
