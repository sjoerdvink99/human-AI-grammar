# PLAN — System X

The design has no goal, no descriptions, and no representation descriptions, and its identifiers are opaque (`r1`…`r59`), so every meaning below is **inferred from the structure** of the 16 processes. I read the design as a **room-scale 3D scene system**:

* Process 1 reconstructs a room from a set of posed photos (images + camera poses + sparse depth). It enhances the photos, estimates depth, fuses everything into a 3D point map, segments and labels objects, clusters them into 3D instances, and extracts a **3D scene graph** (`r10`).
* Process 2 localizes the user in that graph from a new photo.
* Processes 3–6 are side flows on the graph: notes, spoken questions, and spoken idea brainstorming with a refine loop.
* Processes 7–16 edit the scene. You can drag objects directly, speak a command to add a generated object (with or without choosing among options), speak a command to move or modify objects, or click the rendered view and use a property form or an action menu. Every edit runs through one scene engine (`tool_9`), which updates the graph and re-renders the view (`r22`).

The skill asks for confirmation. Per the experiment instructions, I am taking my own recommended defaults and continuing.

## Stack (empty repo → minimal stack)

| Concern | Choice |
| --- | --- |
| Backend | Node 20 + Express + TypeScript (run with `tsx`) |
| Frontend | Vite + React 18 + TypeScript + three.js |
| Model provider | `server/llm.ts › callModel()`: the one function every model step goes through. It spawns `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed. Image inputs are passed as file paths and read with the CLI's `Read` tool |
| Validation | zod schema per model output, plus a JSON Schema for `--json-schema` |
| Image processing | `sharp` (enhancement, crops, SVG rasterisation, pixel access) |
| Persistence | in-memory state mirrored to `data/state.json`; images under `data/` |
| Speech (`model_5 translate`) | browser Web Speech API (the CLI cannot transcribe audio), behind `web/src/speech.ts › translateSpeech()`, with a typed fallback |

## Representations

| id | type (code) | contents | file |
| --- | --- | --- | --- |
| r1 | `ScanImage[]` | scan photos (v1 raw, v2 model-enhanced) | server/types.ts |
| r2 | `CameraPose[]` | per-image position, quaternion, intrinsics (v2 floor-aligned) | server/types.ts |
| r3 | `SparseDepth[]` | sparse metric depth samples per image (u, v, z) | server/types.ts |
| r4 | `DenseDepth[]` | model-estimated relative depth grid per image | server/types.ts |
| r5 | `PointMap` | fused coloured 3D points (v2 adds object labels per point) | server/types.ts |
| r6 | `ObjectMask[]` / `ObjectSegment3D[]` | v1 2D object boxes from the model, v2 filtered, v3 clustered 3D instances | server/types.ts |
| r7 | `ObjectCrop[]` | tight crops of each mask | server/types.ts |
| r8 | `ContextCrop[]` | crops with margin and an outlined box | server/types.ts |
| r9 | `ObjectLabel[]` | name + short description per mask | server/types.ts |
| r10 | `SceneGraph` | object nodes (label, bbox, colour, points or generated asset), view nodes, relation edges, room bounds, structure points, version | server/types.ts |
| r11 | `QueryImage[]` | new photo(s) from the user's position | server/types.ts |
| r12 | `UserPose` | localized position/orientation + match score | server/types.ts |
| r13 | `SceneNote[]` | free-text notes the user writes about the scene | server/types.ts |
| r14/r23/r38/r44/r50 | audio | spoken instruction (browser microphone) | web/src/speech.ts |
| r15/r24/r39/r45/r51 | `string` | transcript | web/src/speech.ts |
| r16 | `string` | answer to a spoken question | server/types.ts |
| r17 | `string[]` | idea suggestions (rounds kept) | server/types.ts |
| r18 | `string` | the selected idea (pinned) | server/types.ts |
| r19 | `ObjectNode[]` | objects in the user's view and reach | server/types.ts |
| r20 | `ObjectNode` | chosen object | web state |
| r21 | `TargetPlacement` | dragged target position + yaw | server/types.ts |
| r22 | visual | three.js render of the graph (`SceneView`) | web/src/SceneView.tsx |
| r25/r40/r46/r52 | `CommandRecord` | intent + slots from model_7 | server/types.ts |
| r26 | `string` | object description extracted from the command | server/tools.ts |
| r27 | `string` | expanded visual prompt | server/types.ts |
| r28/r32 | `GeneratedImage(s)` | SVG image(s) of the new object | server/types.ts |
| r29/r33 | `GeneratedImage(s)` | foreground-only SVG(s) | server/types.ts |
| r30/r34/r35 | `Asset3D` | primitive-based 3D model | server/types.ts |
| r31/r36/r37/r42/r43 | `Placement` | position, yaw, scale, anchor, rationale | server/types.ts |
| r41 | `ObjectNode` | existing object matched by the command | server/types.ts |
| r47/r48/r49 | `EditOp` | a transformation on objects | server/types.ts |
| r53/r54/r55 | `SelectionRecord` | object id + action to apply | server/types.ts |
| r56/r58 | `ViewSelection` | object clicked in the render (+ hit point) | web state |
| r57 | `PropertyInstruction` | form record: x, z, elevation, yaw, scale, colour | server/types.ts |
| r59 | `ActionCategory` | one of remove, duplicate, rotate90, drop_to_floor | server/types.ts |

## Transformations (process order)

| P | step | function | file |
| --- | --- | --- | --- |
| 1 | model_1 modify | `model1EnhanceImage` (model picks parameters, sharp applies them) | server/pipeline.ts |
| 1 | model_2 extract | `model2EstimateDepth` | server/pipeline.ts |
| 1 | tool_1 compose | `tool1ComposePointMap` | server/tools.ts |
| 1 | model_3 extract | `model3DetectObjects` | server/pipeline.ts |
| 1 | tool_2 select | `tool2FilterMasks` | server/tools.ts |
| 1 | tool_3 extract | `tool3ExtractCrops` | server/tools.ts |
| 1 | model_4 assign | `model4LabelObjects` | server/pipeline.ts |
| 1 | tool_4 compose | `tool4LabelPoints` | server/tools.ts |
| 1 | tool_5 cluster | `tool5ClusterInstances` | server/tools.ts |
| 1 | tool_6 extract | `tool6ExtractSceneGraph` | server/tools.ts |
| 2 | tool_7 match | `tool7Localize` | server/tools.ts |
| 3 | human specify | Notes panel | web/src/panels/NotesPanel.tsx |
| 4 | model_5 translate → model_6 generate~ | `translateSpeech` → `model6Answer` | web/src/speech.ts, server/models.ts |
| 5 | model_5 → model_6 generate~ → human specify (loop) | `model6Ideas`, "Refine by voice" | server/models.ts, web/src/panels/AskPanel.tsx |
| 6 | human select | pin an idea | web/src/panels/AskPanel.tsx |
| 7 | tool_8 execute → human select → human specify → tool_9 execute | `tool8ObjectsInReach`, click object, click target + yaw, `tool9Execute` | server/tools.ts, web/src/panels/DirectPanel.tsx |
| 8 | model_5 → model_7 assign → tool_9 extract → model_8 expand~ → model_9 generate~ → model_10 extract → model_11 translate → model_12 generate~ → tool_9 execute | `model7Interpret`, `tool9ExtractDescription`, `model8Expand`, `model9GenerateImage`, `model10Foreground`, `model11ImageTo3D`, `model12Place`, `tool9Execute` | server/models.ts, server/flows.ts |
| 9 | same with n=3 images → human selects asset → model_12 n=3 placements → human selects | `flows.addWithOptions*` | server/flows.ts, web/src/panels/VoicePanel.tsx |
| 10 | model_5 → model_7 → tool_8 match → model_12 placements* → human select → tool_9 | `tool8MatchObject`, `model12Place` | server/tools.ts |
| 11 | model_5 → model_7 → model_12 generate edit → tool_9 | `model12Edit` | server/models.ts |
| 12 | same with 3 alternatives + human select | `model12Edit(n=3)` | server/models.ts |
| 13 | model_5 → model_7 → model_12 select* → tool_9 (all) | `model12Select` | server/models.ts |
| 14 | same + human picks one | `model12Select` | server/models.ts |
| 15 | human select (click render) → human specify (property form) → tool_9 | `PropertyForm` | web/src/panels/InspectPanel.tsx |
| 16 | human select → human specify (action menu) → tool_9 | `ActionMenu` | web/src/panels/InspectPanel.tsx |

## Images

The design lists no images.

## Open choices and defaults taken

* **Input scan.** No real RGB-D capture is available, so the app ships a procedural demo room rendered in the browser with three.js. "Capture demo scan" renders 6 photos with known poses and ray-cast sparse depth. You can also upload your own `scan.json` + photos in the same format.
* **Routing voice commands.** `model_7 assign` classifies the intent (add / move / modify / act-on-set). A "Let me choose" toggle picks the human-in-the-loop variant (P9/P12/P14) over the automatic one (P8/P11/P13). P10 always offers choices.
* **Gating by version.** Processes that start from `r10_2` are enabled as soon as a graph exists. Version numbers are shown in the UI rather than enforced.
* **Generated images** are SVG, because the Claude CLI cannot output raster images. They are rasterised with sharp before the image→3D step.
* **3D assets** are compositions of box/cylinder/sphere/cone primitives.
* **Layout.** Left: process panels in tabs. Centre: the 3D view (r22). Right: the graph outline (r10) and a job log.
