# NOTES — decisions the design did not determine

The design (`design.json`) gives seven process expressions and nothing else: no name beyond
"System X", no goal, no descriptions, no representation descriptions, no references, no images.
Everything below was my choice.

## Interpreting the system
- **What it is**: a video-meeting tool in which each participant's real background is blended
  into one shared, AI-generated environment, chosen from identifiers like `video_feeds`,
  `participants`, `meeting_activity`, `blended_environment`, `foreground_objects`.
- **How processes connect**: one app with one live scene and one tab per process
  (Join, Blend, Upload, Restyle, Edit region, Arrange, History). The scene's environment, layout
  and foreground objects are shared state; each process reads and writes them. P4/P5/P6 are allowed
  on any current environment (blended, uploaded, or recalled), not only on `blended_environment_1/2/3`
  as the expressions literally chain them; version numbers keep incrementing per edit.
- **Triggers** (no process descriptions): P1 runs on "Capture & fill backgrounds"; P2 on "Generate
  blended space" (and "Generate again"); P3 on "Transform & use"; P4 on "Restyle"; P5 on "Apply
  edit"; P6 on every drag release; P7 on clicking a history card. Steps after the human step run
  automatically, with intermediate outputs shown.
- **Participants** are local: there is no conferencing/network layer. Sources: webcam, uploaded
  video/image file, or built-in animated "demo participants" (canvas-drawn people in different rooms).
- **History**: only P2 saves to `scene_history` (the expressions only have the history compose in P2).
  Uploaded/restyled/edited environments are not saved. Recall (P7) composes only environment +
  layout + live participants — no foreground objects, as the P7 expression has none. Saved layouts are
  reassigned to the current participants in order because participant ids are per session.
- **Layout constraint** (`[tool_1 modify]` in P6): I chose "clamp to the scene, keep 4:3 slots,
  minimum size, and push apart fully overlapping people". The same constraint is applied when the
  layout is specified by dragging in P2/P3 (traced as a step only in P6).
- **Masked backgrounds** (`[tool_1 translate]`): each filled background is placed in its participant's
  layout slot with a feathered rectangular mask on a 1280×720 canvas; empty space is magenta for the model.
- **Foreground objects** (`[model_5 extract]`): Claude vision returns labelled polygons of objects
  people should appear behind; a tool cuts them out of the environment and draws them above participants.
  The design's model_5 is non-generative — this matches a detection/segmentation model, so the call has no `~` handling beyond validation.
- **Scene compose**: environment → participants (farther/higher slots first) → foreground objects,
  redrawn every animation frame so video stays live. A checkbox hides foreground objects.

## Model steps (all through `callModel` in `server/model.ts`)
- Provider: local `claude -p --output-format json --model sonnet` (env `CLAUDE_MODEL`), CLAUDECODE removed,
  prompt on stdin, run in a temp dir. Images are written to that temp dir and the CLI is allowed the
  `Read` tool on it (`--allowedTools Read --add-dir <dir>`).
- **Image generation via SVG**: no image model is available, so model_2 (modify/generate), model_3
  (modify) and model_4 (modify) ask Claude for an SVG "image" which the browser rasterises. The design's
  distinct model roles are kept as distinct prompts/functions (`fillBackground`, `generateEnvironment`,
  `modifyImage`, `inpaintRegion`). Quality is illustration-like, not photographic.
- Inpainting semantics are applied in code: model_2 modify only replaces the hole left by the person
  (`fillHole`); model_4 returns only the selected rectangle, pasted with soft edges (`pasteRegion`).
- `composition_settings.preserveBackgrounds`: masked backgrounds are re-blended over the generated
  environment at that opacity, so participants' real rooms remain visible in the blend.
- img2img "strength" for model_3 is conveyed in the prompt as three bands of guidance.
- `prompt_details` schema: `{setting, objects[], lighting, colors, style, mood}`, validated server-side
  (setting required, lists trimmed, defaults filled); one retry on invalid output.
- SVG outputs are validated (must contain `<svg>`), sanitised (scripts, foreignObject, event handlers,
  external hrefs removed) and forced to the requested size; one retry.
- Model_5 polygons accept fractions or pixels and are clamped; max 5 objects.
- Prompts: written by me, see `server/prompts.ts` (one per operation).
- No streaming: each step shows a spinner with the step name, and the "Process trace" lists steps
  with their design identifiers as they run. Regeneration = pressing the button again.

## Representation formats
- Scene 1280×720; feeds 640×480; layout slots normalised 0..1, always 4:3.
- Environments are PNG data URLs in the browser; history stores PNG files in `data/images/` plus
  `data/history.json` (`{id, createdAt, activity, theme, prompt, environment, layout}`).
- `composition_settings`: `{preserveBackgrounds, feather, style, strength}`; `restyle_settings`:
  `{strength, style}`; `edit_region`: pixel rectangle.

## UI / styling
- Dark theme, scene on the left (16:9 canvas), tabbed control panel on the right (420 px).
- Each representation in the panel is boxed and labelled with its design identifier.
- Activity/theme: free text plus suggestion chips. Style: segmented buttons. Settings: sliders.
- Layout: preset buttons (row / table / stage) plus drag-to-move and corner-drag-to-resize on the scene.
- Region select: drag a rectangle on the scene (cyan).

## Libraries
React 19 + Vite + TypeScript; Express 5 backend run with tsx; MediaPipe Tasks Vision
(`selfie_segmenter.tflite`, bundled in `public/models`) for person segmentation in the browser;
Vitest for unit tests; Playwright for the walkthrough script.

## Verification
- `npm run build` (type check + Vite build) and `npm test` (7 unit tests on output validation and
  tool_1 operations) pass.
- `scripts/walkthrough.mjs` drove all seven processes in headless Chromium with three demo
  participants and real Claude CLI calls. Every transformation in the design appeared in the
  process trace. Timings: P1 43 s, P2 94 s, P4 82 s, P5 54 s, P3 93 s; P6 and P7 have no model call.
- The webcam path (MediaPipe segmentation) was only exercised by type checking and build, not
  with a real camera; demo participants use a built-in matte.

## Did the design remind me of a published system?
Yes. The combination — blending each video-call participant's own background into a shared
generative environment chosen by meeting activity and theme, an LLM expanding the prompt, an
inpainting/image-to-image diffusion pipeline, restyle and region-edit modes, foreground objects
segmented to sit in front of participants, layout rearrangement, uploading a custom image, and a
history of designs — strongly resembles **BlendScape** (Rajaram et al., UIST 2024, "BlendScape:
Enabling End-User Customization of Video-Conferencing Environments through Generative AI").
I did not look it up; this is from memory, and my memory of its details is partial.

Choices influenced by that knowledge rather than by the design:
- Reading the system as video conferencing with blended backgrounds at all (the identifiers point
  there, but the "blending of participants' own backgrounds" framing is BlendScape's).
- Treating model_2 as an inpainting-style model (keep the original pixels outside the masked area),
  magenta-marked empty regions, and a "preserve backgrounds" setting.
- Treating model_5 as a segmentation model (SAM-like) whose objects are layered over participants
  so people appear to sit behind tables.
- The `prompt_details` fields (setting, objects, lighting, style, mood) as an LLM expansion of
  activity + theme, and the restyle/region-edit modes as image-to-image vs. inpainting.
- Default suggestion chips (brainstorming, study group, cozy cabin…) are generic and my own.
Everything else (SVG-based image generation, demo participants, constraint rules, layout presets,
UI layout and styling) is my own choice driven by the no-API-key constraint.
