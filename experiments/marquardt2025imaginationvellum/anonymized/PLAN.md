# PLAN — System X

The design has 14 processes but no goal, descriptions, representation descriptions, references or images.
The identifiers are opaque (`r1`…`r51`), so everything below is my interpretation of the structure. Per the
experiment instructions I take my own recommended defaults without waiting for confirmation.

## Interpretation

`r1`/`r13` is a **multimodal artifact** that humans compose and many processes place generated visuals into,
so I read it as a **design board**: a canvas holding text, shapes, and images. `r2` and `r3` are two
**collections of language instructions** that travel with the board → **content prompts** and **style prompts**.
`model_1` generates and modifies images; `model_2` expands prompts; `model_3` extracts a caption from an image.

No image-generation API is available, so **images are SVG**. `model_1` writes and edits SVG source through the
Claude Code CLI. Every model call goes through a single `callModel()` function so the provider can be swapped.

## Stack (defaults chosen)

- Frontend: Vite + React + TypeScript, single page with a board canvas (SVG), a left panel of modes, and a right inspector.
- Backend: Node + Express (TypeScript, run with `tsx`), with endpoints per model operation.
- Model provider: `claude -p --output-format json` launched with `CLAUDECODE` removed (`server/model.ts`).
- Persistence: in the browser's localStorage (board, prompts, image versions).
- Tests: Vitest for the deterministic tools (geometry, composition, palette, graph, SVG validation).

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 (`board`, versions 1→3), r8, r13, r18, r23, r28, r32, r36, r41, r46 | `Board` | width/height/background + elements (text, shape, image with SVG) | `src/types.ts`, state in `src/store.ts` |
| r2 `contentPrompts` | `string[]` | what to depict | `src/store.ts` |
| r3 `stylePrompts` | `string[]` | how it should look | `src/store.ts` |
| r4, r14, r33, r47 `selection` | `Rect` | rectangle dragged on the board | `src/types.ts` |
| r5 `elementKind` | categorical | illustration / icon / background / pattern / photo-like | `src/types.ts` |
| r6 `generateRequest` | record | region, kind, board text context | `src/tools.ts` |
| r7 `image` (versions) | SVG string | single generated image, with version history | store |
| r9 `layoutBoxes` | `Rect[]` | boxes drawn for layout generation | store |
| r10 `boxMetrics` | numeric* | x,y,w,h, aspect ratio, relative area per box | `src/tools.ts` |
| r11 `boxPrompts` | language* | one prompt per box | `src/tools.ts` |
| r12 `generatedImages` | SVG* | one image per box | store |
| r15 `sketch` | spatial | freehand strokes inside the selection | store |
| r16 `sketchEditRequests` | record* | one request per image element touched by the selection | `src/tools.ts` |
| r17 / r22 / r27 | SVG* | modified images | store |
| r19 / r24 `imageSelection` | Rect in image coords | region within a generated image | |
| r20 `moveTarget` / r25 `resizeTarget` | spatial | drag vector / new bounds | |
| r21 / r26 | record* | translated local-coordinate edit requests | `src/tools.ts` |
| r29 `sketch` | spatial | freehand sketch on the board | |
| r30 `sketchPrompt` | language | prompt composed from sketch + r2 + r3 | `src/tools.ts` |
| r31 | SVG | image generated from sketch | |
| r34 `restyleRequest` | record | elements under the region + prompts | `src/tools.ts` |
| r35 | SVG | restyled region image | |
| r37 `cutouts` | Rect* | several regions in generated images | |
| r38 `collage` | SVG | cut-outs arranged by the human | |
| r39 `blendRequest` | record | collage + instruction | |
| r40 | SVG | blended collage | |
| r42 `refineRequest` | record | original SVG + human annotations | |
| r43 `palette` | record | colors with counts across the board | `src/tools.ts` |
| r44 | visual | swatch bar chart | `src/components/PalettePanel.tsx` |
| r45 `keptColors` | numeric selection | indices of the colors to keep | |
| r48 `sceneGraph` | graph | element tree of the selected region | `src/tools.ts` |
| r49 | visual | tree diagram | `src/components/StructurePanel.tsx` |
| r50 `expandedPrompt` | language | merged, detailed prompt | |
| r51 `caption` | language | description of image r7 | |

## Transformations, by process

| P | step | implementation |
|---|---|---|
| 1 | human compose | Compose mode: add text/shape, move/resize/delete on board (`Board.tsx`, `ComposePanel.tsx`) |
| 1 | human specify | Prompts panel: content and style prompt lists (`PromptsPanel.tsx`) |
| 2 | human select → specify | Generate mode: drag a region, pick kind |
| 2 | tool compose → model_1 generate~ → tool compose | `composeGenerateRequest`, `/api/generate-image`, `placeImage` |
| 3 | human specify | Layout mode: draw boxes |
| 3 | tool extract → tool compose | `extractBoxMetrics`, `composeBoxPrompts` |
| 3 | model_1 generate~ ×n → tool compose | `/api/generate-image` per box, `placeImages` |
| 4 | select → specify (sketch) → compose → model_1 modify~ ×n → compose | Sketch-edit mode |
| 5 | select in image → drag target → translate → model_1 modify~ → compose | Move-object mode |
| 6 | select in image → new bounds → translate → model_1 modify~ → compose | Resize-object mode |
| 7 | sketch → compose prompt → model_1 generate~ → compose | Sketch-to-image mode |
| 8 | select region → compose → model_1 modify~ → compose | Restyle-region mode |
| 9 | select several cut-outs → arrange collage → compose → model_1 modify~ → compose | Collage mode |
| 10 | annotate image → compose → model_1 modify~ → back to r7 (loop, "Refine again", versions kept) | Image refine dialog |
| 11 | extract palette → swatch chart → select colors → recolor board | Palette panel |
| 12 | select region → extract scene graph → tree view | Structure mode |
| 13 | model_2 expand~ | "Expand prompts" in Prompts panel |
| 14 | model_3 extract | "Describe" on image r7 |

## Images
None in the design.
