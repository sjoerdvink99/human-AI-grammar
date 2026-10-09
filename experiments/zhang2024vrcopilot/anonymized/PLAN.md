# Plan — "System X" voice-driven scene builder

The design has no goal, description, representation descriptions, references or images, so everything
below is inferred from the expressions alone. Reading: a **spatial canvas (scene)** that the user edits
by **speaking** (audio → transcript → structured request → generated object records → rendered visuals),
plus a **labelled layout** workflow (voice → labelled regions → edit → render into a scene in a chosen
style), an **asset library** for re-placing generated visuals, a **spoken read-back** of the understood
request, and **arrange** operations on many objects.

Recommended defaults (taken without waiting, per instructions):

| Open choice | Default |
| --- | --- |
| Stack | Vite + React + TypeScript frontend, Express (tsx) backend, one package |
| model_1 (speech → text) | Browser Web Speech API (`SpeechRecognition`), audio captured with `MediaRecorder`; typed fallback. Claude CLI cannot transcribe audio and no local STT is installed |
| model_2 (extract) | `claude -p --output-format json --json-schema … --model haiku` |
| model_3 (generate) | `claude -p --output-format json --json-schema … --model sonnet` |
| model_4 (text → speech) | macOS `say` on the backend → WAV; browser `speechSynthesis` fallback |
| Provider seam | `server/model.ts: callModel(role, prompt, schema)` — the only place that spawns the CLI |
| Persistence | `localStorage` (scene, library, layout) |
| Visual encoding | Model emits vector shape records in a 100×100 local box; a deterministic tool validates and renders them as SVG |
| Layout | Left: mode tabs + panel for the active process; centre: canvas; right: library |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 / r11 / r16 / r33 / r36 | `SceneObject[]` (`scene`) | placed objects: id, name, category, x, y, w, h, shapes, optional regionId | `shared/types.ts`, `src/state.ts` |
| r2, r12, r17, r24 | `Blob` (`audio`) | recorded voice instruction | `src/components/VoiceInput.tsx` |
| r3, r23 | `Rect` (`region`) | region drawn on the canvas | `src/components/SceneCanvas.tsx`, `LayoutCanvas.tsx` |
| r4, r13, r18, r25 | `string` (`transcript`) | transcribed instruction | `src/speech.ts` |
| r5 | `ObjectRequest` | subject, attributes, style, count | `shared/types.ts` |
| r14 | `SceneRequest` | theme, elements, style | `shared/types.ts` |
| r19 | `LayoutRequest` | theme, elements | `shared/types.ts` |
| r26 | `RegionRequest` | label (fixed set), description | `shared/types.ts` |
| r6 | `ObjectRecord[]` (`candidateRecords`) | name, category, shapes | `shared/types.ts` |
| r7, r9 | `Visual[]` (`candidates`, `library`) | rendered SVG visuals | `src/state.ts` |
| r8, r10 | `Visual` (`chosen`) | selected visual | `src/state.ts` |
| r15 | `SceneObjectRecord[]` | name, category, bbox, shapes | `shared/types.ts` |
| r20 | `LayoutRecord[]` | label, bbox, description | `shared/types.ts` |
| r21/r27/r29 + r22/r28/r30 | `LayoutRegion[]` (rect + `label` from fixed `LABELS`) | labelled layout | `shared/types.ts` |
| r31 | `Style` (fixed set) | rendering style | `shared/types.ts` |
| r32 | `RegionInstruction[]` | per-region request: label, bbox, description, style, theme | `src/tools.ts` |
| r34 | `string` | read-back sentence | `src/tools.ts` |
| r35 | WAV audio | spoken read-back | `server/tts.ts` |
| r37 | `ArrangeOp` (fixed set) | arrange operation | `shared/types.ts` |
| r38 | `string[]` | selected objects | `src/state.ts` |

## Transformations

| Process | Step | Code |
| --- | --- | --- |
| P1 place object | human specify (draw region + speak) | `SceneCanvas` draw mode + `VoiceInput` |
| | model_1 translate | `src/speech.ts transcribe` |
| | model_2 extract | `POST /api/extract {kind:'object'}` → `server/prompts.ts` |
| | model_3 generate~ | `POST /api/generate/object` |
| | tool translate | `shared/sanitize.ts` + `src/components/ShapeSvg.tsx` (records → SVG) |
| | human select | candidate gallery in `ObjectPanel` |
| | tool compose | `src/tools.ts composeIntoScene` |
| P2 library | human select / human compose | `Library` drag → `SceneCanvas` drop |
| P3 scene | specify / translate / extract / generate~ | `ScenePanel` → `/api/extract {kind:'scene'}` → `/api/generate/scene` |
| | tool translate | `src/tools.ts recordsToScene` |
| | human modify | `SceneCanvas` move / resize / delete |
| P4 layout | specify … generate~ | `LayoutPanel` → `/api/extract {kind:'layout'}` → `/api/generate/layout` |
| | tool translate | `src/tools.ts recordsToLayout` |
| P5 add region | specify (draw + speak) / translate / extract | `LayoutCanvas` + `VoiceInput` → `/api/extract {kind:'region'}` |
| | tool translate | `src/tools.ts requestToRegion` |
| | tool compose | `src/tools.ts addRegion` |
| | human modify | `LayoutCanvas` move / resize / relabel / delete |
| P6 render layout | human specify (style) | style buttons in `LayoutPanel` |
| | tool compose | `src/tools.ts composeRegionInstructions` |
| | model_3 generate~ | `POST /api/generate/regions` |
| | tool translate | `recordsToScene` |
| | human modify | `SceneCanvas` |
| | tool translate (loop back) | `src/tools.ts sceneToLayout` ("Update layout from scene") |
| P7 read-back | tool translate | `src/tools.ts describeObjectRequest` |
| | model_4 translate | `POST /api/tts` → `server/tts.ts` |
| P8 arrange | human select (operation) / human select (objects) / human compose | `ArrangePanel` + shift-click in `SceneCanvas` + `src/tools.ts arrange` |

No steps are added beyond the design.
