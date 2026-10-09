# PLAN — System X

The design gives only expressions: no goal, no descriptions, no representation notes, no images, no references.
Every identifier therefore needs an inferred meaning. The reading below is the one I adopt (the skill says to take my
own recommended default and continue).

## Interpretation

**System X is a product-scene composer.** Users upload product photos. A tool cuts the products out, and an image model
generates a scene *around* reserved product regions from a brief. A segmentation model splits the scene into depth layers,
and a tool composites the exact product pixels into the scene, between background and foreground layers. The scene can then
be refined globally (P4) or within a region (P5), and products can be rearranged (P6). Each generated design is saved to a
gallery (P7). A second mode (P3) puts the products into an *existing* uploaded scene image, which the model edits first.

**Model constraint:** the only model available is the Claude Code CLI, which outputs text. So every "image model" works on
**SVG**: model_2, model_3, and model_4 write SVG, and model_5 segments SVG elements into layers. Raster images (product
photos, uploaded scenes) reach the model through the CLI's `Read` tool as image files.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 | artifact visual * | uploaded product photos (data URLs) | public/app.js `S.photos` |
| r2 | artifact visual * | background-removed product cutouts, transparent PNG, cropped | `S.cutouts` |
| r3_1 | artifact visual * | product reference: cutout flattened on white (what model_2 sees) | `S.references` |
| r3_2 | artifact visual * | vector stand-in ("proxy") of each product, SVG | `S.proxies` |
| r4 | instruction language | subject / scene brief ("what") | brief form `subject` |
| r5 | instruction language | style brief ("how it looks") | brief form `style` |
| r6 | instruction record | settings `{aspect, palette[], lighting, mood, strength}` | brief form `settings` |
| r7 | artifact spatial | layout `{canvas:{width,height}, boxes:[{product,x,y,w,h}]}` | `S.layout` |
| r8 | artifact visual * | placement guides: each proxy translated/scaled into its layout box (SVG fragment) | shared/tools.js `translatePlacements` |
| r9 | artifact record | expanded scene spec `{scene, background, lighting, palette[], props[], composition, avoid[]}` | server/models.js `expandSpec` |
| r10 / r16 / r21 | instruction language | compiled image prompt (generate / modify uploaded scene / refine) | shared/tools.js `composePrompt*` |
| r11 | artifact visual | generated scene SVG, versioned r11_1 → r11_2 (refine) → r11_3 (region edit) | `S.scene` |
| r12 / r17 | artifact visual * | depth layers `{name, depth: background\|foreground, body}` | server/models.js `extractLayers` |
| r13 / r18 | artifact visual | composite SVG: background layers + product cutouts at r7 + foreground layers | shared/tools.js `composeComposite` |
| r14 | artifact record * | saved designs (gallery) | shared/tools.js `composeRecord`, server/store.js |
| r15 | artifact visual | uploaded existing scene (P3), r15_2 = edited SVG | `E.scene` |
| r19 | instruction language | refinement instruction | refine form |
| r20 | instruction record | refine settings `{strength, keep[]}` | refine form |
| r22 | selection spatial | rectangle on the scene | region tool |
| r23 | instruction language | region instruction | region form |
| r24 | artifact record | selected gallery record | gallery |
| r25 / r26 / r27 | visual / spatial / visual | scene and layout extracted from the record, recomposed composite | shared/tools.js `extractRecord`, `composeComposite` |

## Transformations

| process | step | code |
| --- | --- | --- |
| P1 | tool_1 extract r1→r2,r3 | shared/tools.js `removeBackground` + public/app.js `extractProducts` |
| P1 | model_2 modify r3→r3_2 | server/models.js `vectorizeProduct` (POST /api/p1/proxy) |
| P2 | human specify r4,r5,r6,r7 | brief form + layout editor (public/app.js) |
| P2 | tool_1 translate r3_2+r7→r8 | `translatePlacements` |
| P2 | model_1 expand r4,r5,r6→r9 | `expandSpec` (POST /api/expand) |
| P2 | tool_1 compose →r10 | `composeGeneratePrompt` |
| P2 | model_2 generate r10,r8,r7→r11 | `generateScene` (POST /api/p2/generate) |
| P2/3/4/5 | model_5 extract r11→r12 | `extractLayers` (POST /api/layers) |
| P2/3/4/5/6 | tool_1 compose →r13 | `composeComposite` |
| P2 | tool_1 compose →r14* | `composeRecord` + POST /api/designs |
| P3 | human specify r4_2,r5_2,r6_2,r7_2 | edit-mode brief + layout editor over r15 |
| P3 | model_1 expand → r9_2 | `expandSpec` |
| P3 | tool_1 compose → r16 | `composeEditPrompt` |
| P3 | model_3 modify r15→r15_2 | `modifyScene` (POST /api/modify) |
| P4 | human specify r19,r20 | refine form |
| P4 | model_1 expand → r9_3 | `expandSpec` (refine mode) |
| P4 | tool_1 compose → r21 | `composeRefinePrompt` |
| P4 | model_3 modify r11_1→r11_2 | `modifyScene` |
| P5 | human select r22 | rectangle drag on the scene view |
| P5 | human specify r23 | region form |
| P5 | model_4 modify r11_2→r11_3 | `inpaintRegion` (POST /api/inpaint); the patch is clipped to r22 in code |
| P6 | human modify r7_1→r7_2 | drag/resize products on the composite |
| P6 | tool_1 modify r7_2→r7_3 | `modifyLayout` (clamp, snap, keep aspect) |
| P7 | human select r24 | gallery grid |
| P7 | tool_1 extract → r25,r26 | `extractRecord` |
| P7 | tool_1 compose → r27 | `composeComposite` |

## Open choices (defaults taken)

- Stack: Node 20 + Express backend, framework-free ES-module frontend (no build step), `@xmldom/xmldom` for SVG parsing.
- Model provider: `callModel()` in server/model.js runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Persistence: gallery stored in `data/designs.json`; working state is in memory in the browser.
- Images: everything that the model produces is SVG. Product cutouts stay raster and are composited unchanged.
- Layout: three columns (inputs | stage | layers and edits) and tabs for the modes (Compose, Edit uploaded scene, Gallery).
