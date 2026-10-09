# NOTES: decisions the design did not determine

The design gives only types. It has no goal, no description, no process descriptions, no
representation descriptions, no references and no images. Almost everything about *meaning* is
therefore my decision.

## Meaning of the representations
| id | design type | my reading |
|---|---|---|
| r1 | artifact visual | an uploaded figure (chart, diagram, illustration) |
| r2 | artifact language | the narration text explaining the figure |
| r3 | artifact record* | figure elements `{id,name,kind,description,value,aliases[]}` |
| r4 | artifact visual* | model_2's suggested emphasis effect per element, **shown as rendered preview thumbnails**; stored as `{entityId,effect,reason}` |
| r5 | artifact language* | narration split into speakable segments (one scene each) |
| r6 | selection visual* | image crops of each segment's region (model_3's original, kept unchanged when r7 is edited, as the design keeps r6_1) |
| r7 | selection spatial* | a normalized bounding box per segment |
| r8 | artifact record* | links `{segmentId,entityId,phrase,score}` |
| r9 | artifact graph | scene graph: scene nodes (text, duration, effect, framing, box) chained by `next` edges, plus `mentions` edges to entity nodes |
| r10 | artifact visual* | the human's chosen effect per element, picked from a gallery of previews |
| r11 | artifact visual* | the human's chosen camera framing per scene (full / focus / close-up), picked from previews |
| r12 | artifact multimodal | a self-contained HTML player: figure + canvas animation + captions + Web Speech narration |

- **Triggers:** none were specified. The single **Analyze** button runs P1 and P2 in parallel, because both start from r1+r2. P3 runs automatically once both finish. P4 is a guided accordion, panels A→G.
- **model_1 in P1 and P2** is the same model role with two different prompts. model_2 and model_3 have their own prompts. Each call is a separate CLI invocation.
- **Non-generative model steps** (model_2 select, model_3 extract) are constrained. model_2 must pick from a fixed effect library, and invalid picks fall back to `highlight`. model_3 returns pixel boxes, which are clamped and normalized.
- **Validation of `~` outputs:** entities need names, are de-duplicated and get a fixed kind vocabulary. Segments must cover ≥70% of the narration's words, otherwise the call is retried once with the error. All model calls retry once on invalid JSON. Each generative step has **Regenerate** buttons and loading/error states.
- **Matching (tool_1):** an entity name, alias or value found verbatim in a segment scores 1. A multi-word term with partial content-word overlap scores at most 0.9. The threshold is 0.6.
- **Composition (tool_2):** the effect of a scene comes from the first-mentioned linked entity, its framing from r11 (default full), and its duration is about words/2.6 s + 0.6 s, with a minimum of 2 s. In P3 (no regions, effects or framings yet) the result is a draft r9_1. In P4 "Compose scenes" produces r9_2. Recomposing after graph edits asks for confirmation.
- **Versions:** each panel shows a version badge (r3_1 → r3_2 and so on). Only r3_1 is kept, so that "Reset to model output" works. No other step compares or reverts versions.
- **Small additions beyond the strict step list:** deleting an element also deletes its links, and adding a segment adds an empty region. These keep the state consistent.

## UI, styling, libraries
- Two-column layout. The figure is sticky on the left and also serves as the editor for r7 boxes (drag to move, drag the corner to resize, drag outside to draw). The step panels sit in an accordion on the right. The accent colour is orange (#e8590c), with system fonts.
- The effect library has 7 entries: highlight, spotlight, pulse, underline, arrow, tint, none. The framing library has 3: full, focus (region fills ~60%), close-up (~90%).
- The scene graph is shown both as an editable list and as a small SVG node-link view (scenes in a row, entities below).
- Stack: Node 20 with no dependencies (`node:http`, `node:test`) and a vanilla ES-module front end. `shared/` is used by both the browser and the tests. State is kept in localStorage (best effort). Uploaded images go in `uploads/` under a content hash.
- Model provider: `callModel()` in `server/llm.mjs` runs `claude -p --output-format json --allowedTools Read` with `CLAUDECODE` unset. The image is copied into a temp working directory and the model is told to Read it.
- Prompts: one per operation, in `server/models.mjs`. Each asks for JSON only, with the schema written inline.
- Output: an HTML player rather than a video file. Speech uses the browser's speechSynthesis, so audio is not baked into a file.

## Verification
- `npm test`: 8 unit tests (validators, match, compose, reorder, translate, JSON parsing) all pass. `npm run check` passes.
- End-to-end run with `examples/sales.png` and `examples/narration.txt` through the real CLI. The four model steps returned valid output: 11 elements, 5 segments, 5 boxes; about 5–10 s per call.
- A scripted headless-browser walk-through reached every P4 transformation: r3_2, r10, r5_2/r8_2, r11, r7_2, r9_2 → r9_3 and r12 playback, with no console errors.
- Known limits: model_3's boxes are only approximate, which is why the r7 editing step matters. Partial matching can over-link generic words such as "sales"; links can be removed in panel C.

## Did the design remind me of a published system?
Yes. The structure is: a visual plus text, an LLM extracting both visual elements and text segments,
a matching step that links text to visual elements, composition into a graph/sequence, human refinement,
and a "translate" to a multimodal output. This strongly reminded me of **Data Player** (Shen et al., IEEE
VIS 2023/TVCG 2024), which turns a static visualization and a narration into a data video by
linking narration segments to visual elements with an LLM and then composing animations. Related
systems from the same line of work are DataParticles, Narrative Player and "Data comics"-style authoring tools.

Choices that came from that knowledge rather than from the design:
- Reading r1 as a *chart/figure* and r2 as its *narration*, and r12 as a *narrated, animated presentation* (data video).
- Treating r8 as text↔visual-element links and r9 as an animation sequence or scene graph.
- Using animation emphasis effects (highlight, spotlight, pulse and so on), camera framings, and per-scene timing synchronized with speech and captions.

The design determined these: the step order, the actors (which steps are models, tools or humans),
which representations each step sees and produces, and the human editing sequence in process 4.
Data Player works on SVG visualizations and parses marks directly. Here a raster image and a vision model
with bounding boxes are used instead, which follows the design's `visual` and `spatial` media. I did not
look up the original system.
