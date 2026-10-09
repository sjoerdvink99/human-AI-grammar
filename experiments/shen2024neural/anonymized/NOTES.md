# NOTES — decisions the design did not determine

The design gives 19 bare expressions. It has no goal, no system or process descriptions, no
representation descriptions, no references and no images. It fixes only the typed steps: which
role and medium each identifier has, which actor does which operation, and how the processes
connect through shared identifiers. Everything below was my choice.

## 1. What the identifiers mean (the biggest decision)

| id | design type | my interpretation |
| --- | --- | --- |
| r1 | artifact spatial | a 3D scene of primitives (box, sphere, cylinder, billboard). I chose this because nearly every process reads r1 and several write textures or objects back into it. |
| r2 | artifact spatial | the camera (azimuth, elevation, distance, target, fov). It only appears with r1 and is needed to turn r1 into a view (P3, P7). |
| r3 / r4 | selection spatial | the selected object(s), and a point picked on the ground plane |
| P1 tool translate | | "Move here": moves the selection to the picked point, snaps it to a 0.25 grid, nudges it off colliding objects, and re-targets the camera (r2_2) |
| r5, r9, r13, r18, r31, r39 | instruction language | free-text prompts and instructions |
| r6 | artifact visual | the studio image (text-to-image), versioned r6_1…r6_5 by operation |
| r7 | selection spatial | a square frame on the scene view. I made it square so the 512×512 result maps 1:1 onto it. |
| r8, r12, r16 | artifact visual | deterministic flat-shaded renders, with no textures and no grid, so they work as clean structural guides |
| r10, r14, r19 | artifact visual | model_2 images conditioned on those renders. I read model_2 as a ControlNet-like, structure-conditioned generator. |
| r11 | selection record | `{objectId}` picked from a menu. Being a record rather than spatial suggested a menu or list selection. |
| r15 | artifact spatial | freehand sketch strokes over the view. r17 renders them. |
| r20 | selection spatial | crop rectangle on r14. P6 applies the crop to the object chosen in P4 (r11). |
| r21* / r22* | artifact spatial | per-object 3D corner sets, and their projected 2D bounding boxes in the generated image's coordinates |
| r23* | artifact spatial | segments: `{label, elementIds, bbox}`. model_3 is a segmenter (SAM-like). |
| r24* | selection spatial | object↔segment matches: greedy one-to-one on IoU, plus 0.2 when the label and object name share a word, threshold 0.12 |
| P7 final translate | | each matched object gets the matched segment of r10 as its texture ("project image onto scene") |
| r25 / r26 | selection spatial | region on r6 / target object in the scene |
| r27* | selection spatial | segments with ≥70% of their bbox inside r25 (fallback: the one overlapping most) |
| r28* | artifact visual | cut-out SVGs: the segment's elements only, cropped to the segment bbox |
| r29 → r30 | selection → artifact spatial | rectangle → rectangular mask (a clipPath) |
| P10 model_1 modify | | inpainting. The model paints only the masked patch and code composites it inside the mask, so pixels outside the mask cannot change. |
| P11 model_4 expand | | outpainting by 25% on every side. The model paints the surroundings and code places the original unchanged in the centre. |
| P12 model_2 modify | | variation (no human input in the design, so one click) |
| P14 model_7 translate | | image → seamless tileable texture. "Translate" with visual in and visual out was ambiguous; a texture fits the 3D-texturing theme. |
| P15 model_8 extract | | background removal. Not marked generative, so the model only *classifies* element ids as foreground and code builds r33. |
| r34 | label spatial | text labels pinned to rectangles drawn on the scene view. model_6 = layout-to-image (GLIGEN-like). |
| r36 / r37 / r38* | numeric / spatial / visual* | k (number of layers) / a per-element depth estimate in 0..1 from model_5 (not generative) / k layer SVGs from `assignLayers` (value bins, falling back to rank split if a bin is empty) |
| r40 → r1_8 | | model_9 draws one isolated object on a transparent background. The tool adds it to the scene as a camera-facing textured billboard at the camera target, height 2 and width by aspect ratio. I read model_9 as a stand-in for text-to-3D. |
| r41* → r42 → r43 | record* → spatial → visual | camera keyframes {azimuth, elevation, distance, frames} → linearly interpolated camera path (≤240 cameras) → rendered frames shown as a playable animation at 12 fps |

The version numbers r1_4…r1_8 are labels on the scene history entries. Every scene change is
kept as a version and can be reverted.

## 2. Image format and model provider

- **Every visual is SVG.** Claude cannot produce raster images, but it can write and read SVG. Because of this, the "vision" models (segmentation, depth, foreground) work on element ids instead of pixels, and masks and crops are viewBox and clipPath operations.
- Generated SVGs must give every shape or group an `id` and a `data-label`. The client normalises missing or duplicate ids (`web/src/svgdom.ts normalizeSvg`).
- Validation (`shared/svg.ts`): exactly one `<svg>` with a viewBox, balanced tags, a size limit, and sanitising (no script, foreignObject, event handlers, external hrefs, or HTML entities; xlink namespace declared). JSON outputs are checked against the image (unknown element ids are dropped). One automatic retry when validation fails.
- `callModel` runs `claude -p --output-format json --tools "" --system-prompt <role>` with the prompt on stdin, `CLAUDECODE` removed, cwd set to the OS temp dir, and a 240 s timeout. The CLI's default model is used unless `CLAUDE_MODEL` is set.
- Each model instance (model_1 … model_9) has its own system prompt (role), and each operation has its own user prompt (`server/prompts.ts`). model_1 has two prompts because it does two kinds of modify (region and instruction).
- Embedded texture data URLs are removed from model inputs (`compactForModel`) to keep prompts small.

## 3. Prompts (summary; full text in `server/prompts.ts`)

- Shared SVG rules: a fixed viewBox, a whitelist of vector elements, an id and data-label on everything, about 70 elements and 14 KB at most, a "finished illustration" quality bar, and SVG-only output.
- model_2 generate: guide SVGs, each with a name and description, plus the prompt. The instruction is to "keep composition exactly: same viewpoint, positions, sizes and outlines; data-labels say what each block is".
- model_3 extract: whole objects, never parts. It returns `{"segments":[{label, elementIds, bbox}]}` and focuses on the region if one is given.
- model_5: `{"depth":{id: 0..1}}` for the candidate elements chosen by the client (top-level shapes, descending through wrapper groups). A missing id falls back to painter's order.
- model_8: `{"foreground":[ids]}`.
- model_4: paint the whole enlarged canvas; the original will be placed on top at (pad, pad).
- model_1 inpaint: paint only the masked rectangles, fully covering them, and continue colours across the border.

## 4. Stack and libraries

- Vite 6 + React 19 + TypeScript for the frontend; Express 5 + tsx for the backend; Vitest for tests; concurrently for `npm run dev`. No UI library, 3D library, or state library.
- **Custom SVG 3D renderer** (`shared/render.ts`): perspective projection, back-face culling, painter's algorithm per face, Lambert shading, and textures mapped onto faces with an affine `<image>` transform clipped to the face polygon. I chose this over three.js because renders must be SVG so the model can read them, and the same code renders the view, the guides, and the animation frames.
- State lives in a React context (`web/src/store.tsx`) and persists to `localStorage` (scene, camera, versions, and the last 40 images). A ref holds the latest scene so concurrent async steps don't overwrite each other.

## 5. Layout, styling, interaction

- Three columns: inspector (250 px), scene view and process tabs (centre), image studio (420 px). Light neutral theme with a violet accent. Small badges show the design identifier next to each UI element (`r10`, `r34`…).
- Scene view modes: **Select/orbit** (click to select, shift-click to add to the selection, click the ground to pick a point, drag to orbit, wheel to zoom), **Frame**, **Sketch**, **Label**. Overlays: frame (violet, dashed), strokes (black), labels (blue), and the picked ground point (orange ring).
- Process tabs: View→image (P3, P7), Object→image (P4, P6), Sketch→image (P5), Labels→image (P16), Text→object (P18), Animate (P19). Panels stay mounted so their results survive tab switches.
- Image studio: one region-drag tool serves r25 (cut-out, apply to object) and r29 (inpaint); the button you press decides which. r26 defaults to the object currently selected in the scene. Image versions appear in a strip; click one to make it current. Derived outputs (r28*, r32, r33, r38*) appear as galleries with a download link each; transparent ones are shown on a checkerboard and textures are tiled.
- Generative steps show a spinner with elapsed seconds. Errors appear inline and can be dismissed. Regeneration means pressing the button again, and every result is kept: lists for r10, r19, r35, and versions for r6 and r1.
- P7 shows its intermediate representations (projected boxes r22 in orange, segments r23 in blue dashed, a match list r24) on the r10 card, then commits r1_5. The design has no human step before the commit, so it is not gated. Revert is available.
- P18 commits r1_8 automatically after generation, because a tool step follows the model step. It can also be reverted.
- Default scene: house, roof, tree trunk, tree crown, rock.

## 6. Verification

- `npm run typecheck`, `npm run build` and `npm test` (16 unit tests on the tools, validation and composition) pass.
- I ran a headless-browser walkthrough of every process against the real Claude CLI. All 19 processes were reachable and finished, with no console errors. Typical latency: 4–15 s for the JSON operations (segmentation, depth, foreground) and 25–50 s for SVG generation.
- Known limits: outpainting seams can be visible, segmentation quality depends on how the model grouped its SVG, and painter's-algorithm sorting can misorder intersecting objects.

## 7. Did the design remind me of a published system?

Yes, partly. A 3D block-out scene, a camera, views rendered and used as structure guides for
image generation, generated imagery projected back onto the 3D objects, labelled-layout
generation, text-to-object insertion, plus a full image-editing toolbox (inpaint, outpaint,
variation, instruction edit, segmentation cut-outs, background removal, depth layering) made me
think of **Neural Canvas** (Wei et al., CHI 2024: 3D sketching plus generative AI for scenic
design prototyping). It also has some flavour of **3DALL-E** (text-to-image inside 3D CAD) and of
**WorldSmith** (layered, multimodal prompting for world building). My recollection of these
systems is general, not detailed. I did not look any of them up.

Choices that came from that background knowledge rather than from the design:

- Reading r1 as a **3D scene** and r2 as a **camera**. The design only says "spatial".
- Reading P3/P4/P5's model_2 as **structure-conditioned (depth/ControlNet-style) generation** from renders, and P7 as **projecting the generated image back onto scene objects as textures**. The design only gives decompose → translate → extract → match → translate.
- Naming the model roles after familiar components: model_3 = SAM-style segmentation, model_4 = outpainting, model_5 = monocular depth, model_6 = GLIGEN-style layout-to-image, model_8 = background removal, model_9 = a text-to-3D stand-in. The operations and media allowed these readings but did not require them.
- Interpreting model_7 "translate" as **image → tileable texture**. This was my own guess, informed by texturing workflows rather than by any of those papers.

These choices came from the design itself or were arbitrary: the SVG medium (forced by the
no-image-API constraint), the panel layout, the square frame, the matching and selection
thresholds, the billboard insertion for P18, the keyframe camera animation for P19, and all
prompts.
