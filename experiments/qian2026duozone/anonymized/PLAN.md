# PLAN — System X

The design has no goal, no descriptions, no representation texts, no references and no images.
Only the shape of the processes is given. From that shape (voice → text instruction; a collection
of spatial assets with record metadata; a record-shaped instruction; a model that selects and scores,
then assigns; tool_1 that translates/modifies/evaluates spatial artifacts; a manual place-and-drag loop;
human-drawn spatial regions evaluated into a visual overlay), the recommended interpretation is:

**A room layout planner.** The user describes a room by voice or text, picks furniture categories from a
catalog, and a model chooses and arranges furniture in a top-down floor plan that the user can then edit.
A second mode lets the user lay out furniture by hand and check it against keep-clear zones.

Defaults taken (no confirmation was requested, per the experiment instructions):

| Open choice | Default |
| --- | --- |
| Domain | Interior room layout (top-down floor plan, units in cm) |
| Stack | Vite + React + TypeScript frontend, Express (tsx) backend, one package |
| Model provider | `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed, behind `callModel()` in `server/model.ts` |
| Speech-to-text (tool_2) | Browser Web Speech API (no local whisper/ffmpeg available); typing is always possible |
| Spatial rendering (tool_1) | SVG scene engine in `src/engine/` (pure functions) + `SceneView` component |
| Persistence | In-memory React state; scene version history kept for undo / comparison |
| Validation | zod on every model output; ids filtered to known items; numbers clamped |
| Tests | vitest on deterministic tools (tool_1, tool_3) |

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | instruction audio | spoken room request (microphone) | `src/components/VoiceInput.tsx` |
| r2 | instruction language | room request text, e.g. "cozy reading room, sofa facing the window" | `src/App.tsx` state `request` |
| r3 | artifact spatial* | catalog footprints (w × d, shape) per asset | `shared/catalog.ts` `assetFootprints` |
| r4 | artifact record* | catalog metadata (name, category, style, tags, price) | `shared/catalog.ts` `assetRecords` |
| r5 | instruction record | room spec: width, depth, room type, style, budget, door/window walls | `src/components/RoomSpecForm.tsx` |
| r6 | selection categorical* | chosen furniture categories | `CategoryPicker` → `selectedCategories` |
| r7 | artifact spatial* | candidate pool: concrete pieces (asset + quantity) with footprints, unplaced | `candidates` |
| r8 | selection categorical* | model's include/exclude decision per candidate | `modelSelection` |
| r9 | evaluation numeric* | model's relevance score 0–1 per candidate | `modelSelection` scores |
| r10 | evaluation tabular | feasibility table: footprint, area, % of floor, fits, cumulative coverage | `shared/tools.ts` `evaluateFeasibility` |
| r11 | instruction language | layout prompt composed from r2, r5, r7, r8, r9, r10 | `shared/tools.ts` `composeLayoutPrompt` |
| r12 | artifact record | layout plan: x, y, rotation, rationale per piece | model output `layoutPlan` |
| r13 | artifact spatial* | placed instances (clamped, rotated footprints) | `shared/tools.ts` `executeLayoutPlan` |
| r14 | artifact spatial | scene: room shell + instances (versioned r14_1, r14_2 …) | `src/engine/scene.ts` `translateToScene` |
| r15 | selection categorical* | selected scene objects | `SceneView` selection |
| r16 | artifact spatial | scene after a tool operation on the selection | `src/engine/scene.ts` `modifySelection` |
| r17 | artifact spatial* | room shell elements in manual mode: door(s), window(s) along walls | `ManualMode` |
| r18 | selection categorical* | asset(s) chosen from the library | `ManualMode` |
| r19 | artifact spatial* | manually placed furniture | `ManualMode` |
| r20 | instruction spatial | drag / rotate gesture on a placed piece | `ManualMode` pointer handling |
| r21 | artifact spatial* | keep-clear zones drawn by the user | `ManualMode` zones |
| r22 | evaluation visual | conflict overlay (overlaps, zone and opening intrusions) | `src/engine/conflicts.ts` |

## Transformations

| process | step | implementation | file |
| --- | --- | --- | --- |
| 1 | tool_2 translate | Web Speech API transcription into request field | `src/components/VoiceInput.tsx` |
| 2 | human select | category chips | `src/components/CategoryPicker.tsx` |
| 2 | human specify | quantity / variant per category → candidate pool | `src/components/CandidateSpecifier.tsx` |
| 2 | model select ~ | `POST /api/select` → `selectFurniture()` | `server/operations.ts` |
| 2 | tool_3 evaluate | `evaluateFeasibility()` | `shared/tools.ts` |
| 2 | tool_3 compose | `composeLayoutPrompt()` | `shared/tools.ts` |
| 2 | model assign ~ | `POST /api/assign` → `assignLayout()` | `server/operations.ts` |
| 2 | tool_3 execute | `executeLayoutPlan()` | `shared/tools.ts` |
| 2 | tool_1 translate | `translateToScene()` | `src/engine/scene.ts` |
| 2,3 | human select | click / shift-click objects in the scene | `src/components/SceneView.tsx` |
| 2,3 | tool_1 modify | rotate / snap to wall / align / remove selected | `src/engine/scene.ts` |
| 3 | human modify | drag objects directly (new scene version) | `SceneView` |
| 4 | human select | pick asset in library | `src/components/ManualMode.tsx` |
| 4 | human specify | click in the room to place it | `ManualMode` |
| 4 | human specify | drag / rotate gesture (r20) | `ManualMode` |
| 4 | tool_1 modify | apply gesture with grid snapping + bounds clamping; loops | `src/engine/manual.ts` |
| 5 | human specify | draw keep-clear zones | `ManualMode` |
| 5 | tool_1 evaluate | conflict detection → overlay | `src/engine/conflicts.ts` |
| 5 | tool_1 modify | resolve: push furniture out of conflicts, slide openings along their wall | `src/engine/conflicts.ts` |

## Layout

Two tabs: **AI layout** (processes 1–3) as a left column wizard (request → categories → candidates →
model choice → feasibility → prompt → plan) beside a large scene view; **Manual layout** (processes 4–5)
with library on the left, canvas center, zones/check tools on the right.

No images were supplied. No steps were added beyond the design.
