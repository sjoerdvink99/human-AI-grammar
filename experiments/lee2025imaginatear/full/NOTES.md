# NOTES — decisions the design did not determine

The design (`design.json`) fixes the 16 processes, their actors, representations and connections.
It has no references and no images. Everything below is my choice.

## Platform and stack

- **Web app instead of a mobile AR app.** The design describes a phone-based AR system in a scanned
  outdoor place. In a browser with no real location, I **simulate the phone**: a first-person camera
  walks through the reconstructed point cloud, which stands in for the live camera image. Virtual
  objects are drawn through the registration that tool_7 estimates. Its residual error is shown as
  "drift vs. truth", and in AR the objects are offset by that error, as real mis-localization would offset them.
- **Synthetic scanned location.** There's no real scan, so `pipeline/scan.ts` builds a procedural plaza
  (building facade, fountain, benches, trees, street lamps, planter, trash bin, a passer-by) and "scans" it
  with a software ray-caster. Output: 32 RGB frames at 160×120, LiDAR-like depth limited to 6 m, and camera poses.
  The pipeline steps only see these frames, never the ground truth.
- Stack: Node 20 + TypeScript (tsx), Express, Vite, three.js, pngjs, @resvg/resvg-js. Tests: `node:test`.
- Persistence: JSON files under `data/` (scene outputs, `session.json` holding every scene_graph version,
  ideas and chat, generated assets as JSON and images). There is a single session and no user accounts.

## Model actors: what serves each one

All model calls go through `callModel()` (`server/model.ts`). It runs the Claude Code CLI:
`claude -p --output-format json --json-schema <schema> --system-prompt <role prompt>`, with the prompt on stdin
and CLAUDECODE removed. Built-in tools are disabled, except `Read`, which vision steps use to view image files.
The default model is `sonnet`. model_9 and model_11 default to `haiku`: with `sonnet`, several-KB outputs (SVG, meshes) often took over 10 minutes from the CLI here, while `haiku` took 15–20 s. Any role can be overridden with `HAI_MODEL_<role>`. model_9 returns plain text (the SVG is extracted with a regex); all other roles use `--json-schema` structured output. Failed calls get one retry. At most 4 calls run concurrently.

| Actor | Design says | What I used |
|---|---|---|
| model_1 | image blurring model | **Deterministic stand-in**: a skin-chromaticity detector plus box blur (`blurFrames`). |
| model_2 | monocular depth model | **Deterministic stand-in**: a ground-plane and column-propagation depth prior from colour (`inferDepth`). tool_1 aligns its scale to the sensor depth using the median ratio. |
| model_3 | 3D instance mask proposal network | **Deterministic stand-in**: removes the ground, then takes connected components at two scales (fine and colour-coherent, coarse and spatial) to get overlapping proposals. |
| model_4 | vision-language model | Claude reads the object crop and the context crop and returns `{label, confidence}`. The prompt also gives the masked points' bounding-box size. Results are cached by crop hash. |
| model_5 | speech transcription | The browser's Web Speech API. A typed text field is always available as a fallback. |
| model_6 | Brainstorming agent | Claude. Separate prompts for a single idea (P4) and for the conversation (P5, 3 suggestions per turn). |
| model_7 | Action Plan agent | Claude, with an `ActionPlan` schema (`create / retrieve / update / remove`). |
| model_8 | prompt booster | Claude. |
| model_9 | text-to-image | **Claude (haiku) draws an SVG** (no image model is available). The server validates it (single `<svg>`, no scripts or external refs) and rasterizes it with resvg. In AI-assisted mode, the "three asset generators" are three calls with different style configurations (flat vector / low-poly / cartoon). |
| model_10 | foreground segmentation | **Deterministic stand-in**: flood fill from the border against the dominant border colour, keep the largest blob, crop, alpha. |
| model_11 | single-image-to-3D | Claude (haiku) views the foreground image and outputs a **composition of coloured primitives** (box/sphere/cylinder/cone/torus, in metres). The server validates and re-grounds it (`sanitizeParts`). |
| model_12 | Assembly agent | Claude, with separate prompts and schemas for placement, pose update and removal selection. In AI-assisted mode, the three calls get different "arrangement variant" instructions so the options differ. |

The four deterministic stand-ins keep the design's function boundaries, so a learned model can replace each one.

## Interpretation of the processes

- **Modes** are one global categorical toggle: Manual / AI-assisted / AI-decided.
  - Manual mode disables voice commands and AI brainstorming.
  - Manual tools (library placement, the tap inspector, sticky notes) stay available in every mode, because the design treats processes 3, 7, 15 and 16 as mode-independent.
- **One "Speak to AI" entry point** for processes 8–14. The design gives each process its own audio identifier
  (creation_audio, edit_audio, removal_audio, existing_asset_audio), but which one a request is can only be known
  after model_7 runs. So one pipeline transcribes, runs model_7, then branches on `action`:
  create → P8/P9, retrieve → P10, update → P11/P12, remove → P13/P14.
- **user_pose in model_7.** I followed the state sequences literally:
  - In AI-decided create (P8), model_7 receives user_pose.
  - In P9 and P10, user_pose is dropped after transcription, so model_7 does not see it.
  - Because the decision happens before the branch is known, AI-decided mode passes the pose and AI-assisted mode does not.
  - The user pose the server keeps is the tracked pose at the time of the command: localization result composed with later device motion.
- **The library catalogue is in model_7's prompt.** The design's state for model_7 lists only the scene graph and the request. Without the catalogue the agent could not decide "this refers to a preset or previously generated asset" (P10). This is the one place where a prompt uses information the preceding state does not list.
- **P10 in AI-decided mode** applies a single placement automatically. The expression always contains `[human select]`, but the description says the user picks "in AI-assisted mode".
- **Selected idea (P6)** is pinned at the top of the brainstorm panel. The design gives it no downstream consumer, so it does not prefill commands.
- **AI-decided brainstorm ideas (P4)** become blue sticky notes next to the manual ones.
- **Quantity** in the action plan is recorded and shown to model_12, but every request places a single object.
- **Generated assets**: only the mesh the user chooses (or the single AI-decided mesh) is saved to the library. These become the "previously generated" assets that tool_8 can retrieve.
- **Scene graph versions** are all kept (capped at 50). There is no undo UI, because the design has no revert step.
- **Manual placement (P7) is not collision-checked**: the human decides. Manually placed objects initially face the user.
- **Removal safety**: tool_9 and model_12 validation both refuse to remove or update real (scanned) objects. Only virtual objects can change.
- **Placement validation** happens where placements are produced:
  - positions are clamped to the location bounds and scale to 0.1–5;
  - a collision check nudges placements off scanned objects along a spiral search;
  - the rationale is annotated "(nudged to avoid overlap)" when this happens.

## Process 1 details

- Fusion uses sensor depth where it exists and scale-aligned inferred depth beyond 6 m (up to 22 m). It back-projects into a 10 cm voxel grid and keeps voxels seen in at least 2 frames.
- tool_2 merges masks when overlap / smaller mask > 0.6, and drops masks with fewer than 25 points.
- tool_3 picks the frame with the most depth-consistent visible points, penalising objects cut by the image border. The context crop is 3× the object box.
- tool_5 is DBSCAN per label (eps 0.7 m, minPts 4, minimum cluster 12 points). With eps 0.4 the facade split into 12 pieces; with 0.7 it splits into 4.
- tool_6 uses robust (2–98 %) bounding boxes. Relations are `near` (gap < 1.5 m), compass relations (`north_of`, …) within 4 m, and `on_top_of`.
- Process 1 runs from the CLI (`npm run prepare-scene`) or from the "Prepare location" tab, which shows every step's intermediate images.

## Localization (tool_7)

- The phone captures 3 low-resolution (48×32) greyscale frames while panning ±0.45 rad. The relative yaw comes from the "IMU".
- The server matches them against a keyframe database rendered from the scan with the same point-splat renderer: a 2 m grid × 16 headings.
- Scoring is NCC plus a coverage term, followed by coordinate-descent refinement.
- In tests the error ranged from about 0.1 m to 2.5 m. The UI shows the error honestly.

## UI and interaction

- Full-screen 3D view.
- Top bar: brand and location, a tab switch (Author in AR / Prepare location), and the mode segmented control.
- Bottom dock: Localize, Library, Brainstorm, Speak to AI, Scene graph.
- One right-hand panel for the active tool.
- Navigation: drag to look, WASD/arrows or the on-screen D-pad to walk.
- Library and placement need localization first. A yellow reticle shows the tap point on the scan; a low real surface below 1.2 m (e.g. a bench) can be a support.
- Manually placed objects initially face the user.
- Inspector: sliders for x, z, elevation, rotation (°) and scale, with a live preview, then Apply / Revert / Delete.
- AI jobs show a live step list with each step's output: plan JSON, prompts, reference and foreground images, part counts.
  - Mesh choices show the reference image, the foreground and a 3D thumbnail.
  - Placement and pose options appear as numbered translucent "ghosts" in AR, colour-matched to the option cards.
  - Removal options highlight their targets in red on hover.
  - Every human choice point has **Regenerate** and **Cancel**.
- Styling: dark translucent panels, teal accent, yellow sticky notes.

## Known limitations

- The Claude CLI was intermittently slow or stalled during development. Some stalls lined up with gaps in the wall clock (the machine was suspended). Generation jobs therefore take from tens of seconds to minutes, and the per-call timeout is 240–300 s with one retry.
- The ray-cast scan and the stand-in vision steps make some artifacts: the facade is split into 4 nodes, and labels like "pole" appear for planter or lamp fragments.
- Speech needs a browser with Web Speech support; otherwise use the text field.

## Did the design remind me of a published system?

Yes. The combination reminded me of recent research prototypes for **LLM-assisted AR authoring in outdoor or
scanned environments**:
- an offline 3D scene graph (OpenMask3D-style mask proposals plus VLM labels, then DBSCAN);
- a visual positioning service;
- Brainstorming / Action Plan / Assembly agents;
- text → image → foreground → single-image-to-3D asset generation;
- manual, AI-assisted (3 options) and AI-decided modes.

I can't name one specific paper with confidence. The pipeline resembles OpenMask3D for the
masks-then-crop-then-label structure, and LLM-based 3D layout work (e.g. LayoutGPT/Holodeck-style
assembly agents). The asset chain resembles typical "text-to-image + background removal + image-to-3D (e.g. TripoSR/Zero123-class)" setups.

Choices that came from that background knowledge rather than from the design:
- reading model_3 as producing *overlapping multi-scale proposals* that tool_2 then merges;
- using **object + context crops** for VLM labelling;
- reading tool_7 as image-to-keyframe matching against the scan;
- telling model_8 to ask for a "plain background, single centred object, 3/4 view", because foreground segmentation and image-to-3D work best on such images;
- framing the three AI-assisted options as differently styled generators and differently instructed assembly calls.

Everything else came from the design text or from implementation convenience. That covers the primitive-composition meshes, the SVG image generator, the synthetic plaza, the simulated phone and the UI layout.
