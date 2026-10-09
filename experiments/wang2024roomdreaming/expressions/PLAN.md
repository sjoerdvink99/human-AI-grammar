# PLAN — System X (room redesign from a photo)

The design has no goal, description, representation descriptions, references or images.
From the identifiers I infer: a user uploads a photo of a room; models extract a
segmentation map and a depth map; the user writes requirements and sets controls; a model
expands these into new design directions; a tool composes image prompts; an image model
generates redesigned-room images that keep the room's structure (segmentation + depth as
conditioning). The user likes/bookmarks designs, which feed back as preferred prompts, edits
requirements/controls, and generates the next round (loop).

## Stack (repository was empty)

- Backend: Node 20 + Express + TypeScript (run with `tsx`), `zod` for validating model outputs.
- Frontend: Vite + React + TypeScript, plain CSS.
- Models: every model step goes through `callModel()` in `server/model.ts`, which spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swap
  provider by replacing that one function.
- Image generation (model_4): no image model is available, so Claude produces an **SVG
  rendering** of the redesigned room, laid out on the segmentation polygons and shaded by
  depth. Rendered as an `<img>` (data URL, so no script execution). Swappable via
  `generateDesignImage()`.
- Persistence: uploaded photo stored in `data/uploads/`; session state in the browser
  (React state, with all rounds kept). "Export session" downloads JSON.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| room_image | artifact visual | uploaded room photo (JPEG, resized ≤1024px), server path + data URL | `shared/types.ts` `RoomImage` |
| segmentation_map | artifact spatial | list of regions `{label, category, polygon[[x,y]] in 0..1}` | `SegmentationMap` |
| depth_map | artifact spatial | coarse grid `rows×cols` of depths 0 (near)…1 (far) + per-region mean depth | `DepthMap` |
| requirements | instruction language | free-text brief from the user | `Brief.requirements` |
| controls | instruction record | `{roomType, style, palette, mood, budget, structureFidelity 0..1, novelty 0..1, numDesigns 1..6}` | `Controls` |
| preferred_prompts | instruction language* | image prompts of liked/bookmarked designs | `string[]` |
| new_directions | instruction language* | N short design-direction texts from model_3 | `string[]` |
| image_prompts | instruction language* | one composed prompt per direction | `ImagePrompt[]` |
| designs | artifact visual* | generated images (SVG) each with its prompt and round | `Design[]` |
| liked_bookmarked | selection record | `{[designId]: {liked, bookmarked}}` | `Selection` |

Versions (`_1`, `_2`) map to rounds: each round stores its requirements, controls,
preferred prompts, directions, prompts and designs, so earlier rounds stay visible.

## Transformations

| Process | Step | Implementation | File |
| --- | --- | --- | --- |
| 1 | upload room_image | Upload panel | `src/components/RoomPanel.tsx` |
| 1 | [model_1 extract] → segmentation_map | `extractSegmentation()` (vision prompt, JSON) | `server/steps.ts` |
| 1 | [model_2 extract] → depth_map | `extractDepth()` (separate vision prompt, JSON) | `server/steps.ts` |
| 2 | [model_3 expand]~ → new_directions | `expandDirections()` (room image in context in round 1) | `server/steps.ts` |
| 2 | [tool compose] → image_prompts | `composeImagePrompts()` deterministic template | `shared/compose.ts` |
| 2 | [model_4 generate]~ → designs | `generateDesignImage()` per prompt, parallel, SVG | `server/steps.ts` |
| 3 | [human select] → liked_bookmarked | ♥ / ★ buttons on each design card | `src/components/DesignCard.tsx` |
| 3 | [tool expand] → preferred_prompts_2 | `expandPreferredPrompts()` deterministic | `shared/compose.ts` |
| 3 | [human modify] → requirements_2, controls_2 | editable brief form | `src/components/BriefPanel.tsx` |
| 3 | model_3 → tool → model_4, loop back | "Generate next round" button | `src/App.tsx` |

## Open choices (defaults taken)

- Provider: Claude Code CLI, model `sonnet` (env `CLAUDE_MODEL`).
- Image generation: SVG illustration by Claude (no image model available).
- Layout: left column room (photo, segmentation overlay, depth) + brief; right gallery by round.
- Persistence: in-browser only, plus JSON export.
- Selection semantics: liking or bookmarking a design both add its prompt to preferred prompts;
  bookmarks are also collected in a strip.

No steps were added beyond the design.
