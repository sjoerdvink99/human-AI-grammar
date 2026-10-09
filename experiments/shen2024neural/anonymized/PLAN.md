# PLAN — implementing "System X" from design.json

The design has 19 processes, no goal, no descriptions, no representation descriptions,
no references and no images. Everything below that interprets an identifier is an
inference (see NOTES.md). Default taken for every open choice; no confirmation awaited.

## Interpretation in one paragraph

`r1` is a spatial artifact that almost every process reads and many write back to; `r6`
is a visual artifact generated from text and then edited in many ways. Read together,
the design describes a **3D scene + generative image studio**: the user blocks out a
simple 3D scene (`r1`) with a camera (`r2`), renders views of it, generates images
conditioned on those views, and projects generated imagery back onto the scene as
textures. A separate text-to-image canvas (`r6`) supports inpainting, outpainting,
variation, instructed edit, texture translation, background removal, segmentation into
cut-outs and depth layering.

Because no image-generation API is available, **every visual artifact is an SVG
document** (512×512 viewBox unless outpainted). Claude can write and read SVG, so all
model steps run through `claude -p` and outputs are validated/sanitised as SVG.

## Stack

- Frontend: Vite + React + TypeScript (`web/`), no UI library, hand-written CSS.
- Backend: Node + Express + TypeScript run with `tsx` (`server/`).
- Model provider: one function `callModel(role, input)` in `server/model.ts` that shells
  out to `claude -p --output-format json --tools "" --system-prompt …` with `CLAUDECODE`
  removed from the environment. Swap provider by replacing that function.
- Shared pure logic (scene renderer, matching, assignment, SVG utils) in `shared/` so
  it can be unit-tested with Vitest.
- Persistence: browser `localStorage` (scene, camera, image history).

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 scene | artifact spatial | `Scene`: list of primitives (box/sphere/cylinder/billboard) with position, size, rotationY, colour, optional texture SVG, name | shared/types.ts |
| r2 camera | artifact spatial | `Camera`: azimuth, elevation, distance, target, fov | shared/types.ts |
| r3 | selection spatial | selected object id(s) in the scene view | web state `selectedIds` |
| r4 | selection spatial | target point on ground plane clicked in the scene view | web state `dropPoint` |
| r5 | instruction language | text prompt for text-to-image | ImageStudio |
| r6 | artifact visual | generated SVG image, versioned (r6_1..r6_5 kept in history) | `ImageDoc` |
| r7 | selection spatial | framing rectangle drawn on the camera view | SceneView frame tool |
| r8 | artifact visual | deterministic SVG render of r1 from r2 cropped to r7 | shared/render.ts |
| r9 | instruction language | prompt for view-conditioned generation | ViewGenPanel |
| r10 | artifact visual | generated image conditioned on r8 | ViewGenPanel |
| r11 | selection record | `{objectId}` chosen from the object list | ObjectGenPanel |
| r12 | artifact visual | isolated render of one object | shared/render.ts |
| r13 | instruction language | prompt for object appearance | ObjectGenPanel |
| r14 | artifact visual | generated object appearance image | ObjectGenPanel |
| r15 | artifact spatial | freehand sketch strokes drawn over the view | SketchPanel |
| r16, r17 | artifact visual | scene render and sketch render | shared/render.ts |
| r18 | instruction language | prompt for sketch+scene generation | SketchPanel |
| r19 | artifact visual | generated image from scene+sketch | SketchPanel |
| r20 | selection spatial | crop rectangle on r14 | ObjectGenPanel |
| r21* | artifact spatial | per-object 3D footprints decomposed from scene+camera | shared/project.ts |
| r22* | artifact spatial | per-object 2D image-space boxes | shared/project.ts |
| r23* | artifact spatial | segments of an image: `{label, bbox, elementIds}` | model_3 |
| r24* | selection spatial | object↔segment matches | shared/match.ts |
| r25 | selection spatial | region rectangle on r6 | ImageStudio |
| r26 | selection spatial | target object in scene | ImageStudio → scene |
| r27* | selection spatial | segments chosen inside r25 | shared/match.ts |
| r28* | artifact visual | cut-out SVGs | ImageStudio gallery |
| r29 | selection spatial | inpaint region rectangle(s) on r6 | ImageStudio |
| r30 | artifact spatial | mask derived from r29 | shared/svg.ts |
| r31 | instruction language | edit instruction | ImageStudio |
| r32 | artifact visual | tileable texture translation of r6 | ImageStudio |
| r33 | artifact visual | foreground extracted (background removed) | ImageStudio |
| r34 | label spatial | text labels pinned to regions of the view | LayoutPanel |
| r35 | artifact visual | layout-to-image result | LayoutPanel |
| r36 | instruction numeric | number of depth layers k | ImageStudio |
| r37 | artifact spatial | per-element depth map (0..1) | model_5 |
| r38* | artifact visual | k layer SVGs | ImageStudio |
| r39 | instruction language | text description of a new object | ObjectFromTextPanel |
| r40 | artifact visual | generated object SVG | ObjectFromTextPanel |
| r41* | artifact record | camera keyframes `{azimuth, elevation, distance, frames}` | AnimatePanel |
| r42 | artifact spatial | interpolated camera path | shared/animate.ts |
| r43 | artifact visual | rendered frames (playable) | AnimatePanel |

## Transformations (process order)

| P | step | actor/op | implementation |
| --- | --- | --- | --- |
| 1 | r1_1 → r1_2 + r2_1 | human generate | SceneView toolbar: add primitives, orbit camera |
| 1 | → r3 + r4 | human select | click object, then click ground point |
| 1 | → r1_3 + r2_2 | tool translate | `placeObjects()` in shared/scene.ts (move, snap, camera re-target) |
| 2 | r5 → r6 | model_1 generate~ | `/api/model/model_1/generate` |
| 3 | → r7 | human select | drag frame on scene view |
| 3 | → r8 | tool translate | `renderScene(scene, camera, frame)` |
| 3 | → r9 | human specify | prompt field |
| 3 | → r10 | model_2 generate~ | `/api/model/model_2/generate` (conditioned on r8) |
| 4 | → r11 | human select | object list picker |
| 4 | → r12 | tool translate | `renderObject()` |
| 4 | → r13, r14 | human specify, model_2 generate~ | ObjectGenPanel |
| 5 | → r1_4 + r15 | human generate | edit scene + sketch strokes |
| 5 | → r16 + r17 | tool translate | `renderScene()` + `renderSketch()` |
| 5 | → r18, r19 | human specify, model_2 generate~ | SketchPanel |
| 6 | → r20 → r1_7 | human select, tool translate | crop on r14, `applyTexture()` |
| 7 | decompose → translate → extract → match → translate | tool, tool, model_3, tool, tool | `decomposeScene`, `projectObjects`, `/model_3/extract`, `matchSegments`, `applyProjectedTextures` |
| 8 | select r25+r26 → model_3 extract → tool select → translate → r1_6 | | ImageStudio "Apply to object" |
| 9 | select r25 → model_3 extract → tool select → r28* | | ImageStudio "Cut out" |
| 10 | select r29 → mask r30 → model_1 modify~ → r6_2 | | inpaint |
| 11 | model_4 expand~ → r6_3 | | outpaint |
| 12 | model_2 modify~ → r6_4 | | variation |
| 13 | specify r31 → model_1 modify~ → r6_5 | | instructed edit |
| 14 | model_7 translate~ → r32 | | to tileable texture |
| 15 | model_8 extract → r33 | | remove background |
| 16 | human generate r34 → model_6 generate~ → r35 | | LayoutPanel |
| 17 | specify k → model_5 extract r37 → tool assign → r38* | | depth layers |
| 18 | specify r39 → model_9 generate~ r40 → tool translate → r1_8 | | new billboard object |
| 19 | specify r41* → tool translate r42 → tool execute r43 | | camera animation |

## Images
None in the design.

## Open choices and defaults taken
- Model provider: local Claude Code CLI (required by the experiment); SVG as image format.
- Persistence: localStorage; image versions kept in a history strip.
- Layout: three-column app — left tool panels (tabs per process), centre scene view, right image studio.
- Process 7 is triggered by a "Project onto scene" button that appears under each r10 result.
