# PLAN — System X

The design has ten processes, no goal, no descriptions, no representation notes, no references and no images.
Everything below about *what* each identifier contains is inferred from the structure and must be read as the
recommended default (taken without waiting, per the experiment instructions).

**Inferred purpose:** an image-creation workspace. A prompt produces candidate images. One candidate becomes the
working image. The user refines it by reference/sketch, by regional instructions, by blending in another image, or
by composing a scene. An exploration graph records every prompt and image so earlier branches can be revisited.

**Key constraint:** the only model available is the Claude Code CLI, which cannot output raster images. So every
`visual` artifact the model produces is an **SVG illustration** (512×512 viewBox). Human-provided visuals (sketches, uploads)
can be SVG (from the sketch pad) or raster (PNG/JPEG upload). The model sees SVGs as source text and rasters through the
CLI's `Read` tool.

## Stack
- Vite + React + TypeScript frontend (`src/`)
- Express + TypeScript backend (`server/`), run with `tsx`
- Model provider: one function `callModel()` in `server/provider.ts` → `claude -p --output-format json` with `CLAUDECODE` removed
- Persistence: server writes the whole session state to `data/state.json` (debounced save from client)
- Tests: vitest for deterministic tools and SVG validation

## Representations

| id | type | contents (inferred) | file |
|---|---|---|---|
| r1 prompt | `string` versions | text prompt describing the desired image | `src/state.ts` (`prompt`, `promptHistory`) |
| r2 generations | `Visual[]` | candidate images generated from r1 | `src/state.ts` (`generations`) |
| r3 working image | `Visual` versions | the selected main artifact; history kept for revert | `src/state.ts` (`working`, `workingHistory`) |
| r4 sketch prompt | `string` | prompt for sketch-to-image mode | `src/views/SketchMode.tsx` state |
| r5 reference | `Visual` | user-made sketch (sketch pad SVG) or uploaded image | `src/components/ReferenceInput.tsx` |
| r6 reference variations | `Visual[]` | candidates conditioned on r5 | P2/P3 view state |
| r7 sketch result | `Visual` | chosen sketch-to-image result | `SketchMode` state |
| r8 regional instructions | `RegionInstruction[]` text | one edit instruction per region | `RegionalEdit.tsx` |
| r9 drawn regions | `Rect[]` (canvas px) | rectangles drawn on r3, one per instruction | `RegionalEdit.tsx` |
| r10 region spec | `RegionSpec[]` | normalized 512-viewBox boxes + textual location | `src/tools/regions.ts` |
| r11 regional variants | `Visual[]` | candidates | `RegionalEdit.tsx` |
| r12 exploration graph | `Graph` (nodes/edges) | prompt nodes and image nodes, parent links | `src/tools/graph.ts`, `state.graph` |
| r13 graph selection | `nodeId` | selected node | `state.selectedNodeId` |
| r14 / r17 graph candidates | `Visual[]` | candidates generated from a node | `GraphPanel.tsx` |
| r15 / r18 chosen graph image | `Visual` (graph node) | the node the user picks | `state.selectedNodeId` / `state.blendSource` |
| r16 branch instruction | `string` | new instruction for branching from a node | `GraphPanel.tsx` |
| r19 overlay composite | `Visual` (SVG) | r18 placed over r3 by the user | `src/tools/overlay.ts`, `BlendEdit.tsx` |
| r20 blend region | `Rect` | region to harmonize | `BlendEdit.tsx` |
| r21 blend instruction | `string` | what to do in that region | `BlendEdit.tsx` |
| r22 blend variants | `Visual[]` | candidates | `BlendEdit.tsx` |
| r23 extra images | `Visual[]` | images from gallery/graph/uploads to compose with r3 | `SceneMode.tsx` |
| r24 scene elements | `Visual[]` | images placed on the layout canvas | `SceneMode.tsx` |
| r25 layout | `LayoutItem[]` | position/size of each element | `SceneMode.tsx` |
| r26 scene description | `string` | prompt for the composed scene | `SceneMode.tsx` |
| r27 layout spec | `LayoutSpec[]` | normalized boxes + textual placement | `src/tools/layout.ts` |
| r28 composed scene | `Visual` versions | model-composed scene; versions kept | `SceneMode.tsx` |

## Transformations

| process | step | implementation |
|---|---|---|
| P1 | `[model generate]~` r1→r2* | `server/operations.ts: generateFromPrompt`; UI `PromptPanel.tsx` |
| P1 | `[human select]` r2*→r3 | gallery click "Use" in `Gallery.tsx` |
| P2 | `[human generate]` r5 | sketch pad / upload in `ReferenceInput.tsx` |
| P2 | `[model generate]~` r4+r5→r6* | `generateFromSketch` |
| P2 | `[human select]` →r7 | `SketchMode.tsx` |
| P3 | `[human generate]` r5_2 | `ReferenceInput` inside `ReferenceEdit.tsx` |
| P3 | `[model modify]~` r3+r1+r5→r6* | `modifyWithReference` |
| P3 | `[human select]` →r3_2 | `ReferenceEdit.tsx` |
| P4 | `[human specify]` r8* | instruction list in `RegionalEdit.tsx` |
| P4 | `[human select]` r9* | rectangles drawn on `RegionCanvas.tsx` |
| P4 | `[tool translate]` r9*→r10* | `src/tools/regions.ts: translateRegions` |
| P4 | `[model modify]~` →r11* | `modifyRegions` |
| P4 | `[human select]` →r3_3 | `RegionalEdit.tsx` |
| P5 | `[tool compose]` r1+r2*→r12 | `src/tools/graph.ts: composeGraph` (runs automatically after each P1 generation) |
| P6 | `[human select]` r13 | click a node in `GraphPanel.tsx` |
| P6 | `[tool extract]` →r1,r3 | `graph.ts: extractNode` — sets prompt and working image |
| P6 | `[human modify]` r1_2 | edit prompt field in graph panel |
| P6 | `[model modify]~` →r14* | `modifyFromNode` |
| P6 | `[tool expand]` →r12_2 | `graph.ts: expandGraph` |
| P6 | `[human select]` →r15 | click a new node |
| P7 | `[human select]` r13_2, `[human specify]` r16 | graph panel "Branch" field |
| P7 | `[model generate]~` →r17* | `generateBranch` (context: node lineage prompts from r12) |
| P7 | `[tool expand]` →r12_3; `[human select]` →r18 | `expandGraph`; "Blend into working image" picks r18 |
| P8 | `[human compose]` r3+r18→r19 | drag/resize overlay in `BlendEdit.tsx`, `tools/overlay.ts` |
| P8 | `[human select]` r20, `[human specify]` r21 | rectangle + text field |
| P8 | `[model modify]~` →r22* | `blendRegion` |
| P8 | `[human select]` →r3_4 | `BlendEdit.tsx` |
| P9 | `[human compose]` r3+r23*→r24*+r25 | `SceneMode.tsx` layout canvas |
| P9 | `[human specify]` r26 | scene description field |
| P9 | `[tool translate]` →r27 | `src/tools/layout.ts: translateLayout` |
| P9 | `[model compose]~` →r28 | `composeScene` |
| P10 | `[human modify]` r25_2 → translate → compose →r28_2 | same view, "Recompose" button; earlier r28 versions kept |

## Open choices and defaults
- Provider: Claude Code CLI (`sonnet` alias, override `CLAUDE_MODEL`). One call per candidate, run in parallel, 3 candidates by default.
- Images: SVG output, validated and sanitized server-side (must parse as `<svg>`, scripts/event handlers/external refs stripped, viewBox forced to 0 0 512 512).
- Layout: three tabs — Workspace (P1, P3, P4, P5–P8), Sketch to image (P2), Scene composer (P9–P10).
- Region selection: rectangles.
- Persistence: JSON file on server.
