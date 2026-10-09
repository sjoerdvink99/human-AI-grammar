# NOTES — decisions the design did not determine

The design (`design.json`) provides 16 grammar expressions and nothing else: no goal, no
description, no representation descriptions, no per-process descriptions, no references, no
images. Everything below is my choice.

## Overall interpretation
- **Domain**: in-situ AR content authoring. I inferred it from the identifiers (rgb frames + depth
  + camera poses → point cloud → scene graph; user pose; preset/generated meshes; AR scene).
- **The "real world"**: with no AR device, I built a synthetic outdoor plaza in three.js
  (`web/src/world.ts`): fountain, two benches, picnic table, two trees, lamp post, trash can,
  rock, hedge and a building facade. The system only sees it through simulated sensors.
- **Simulated sensors** (`web/src/capture.ts`): 320×240 RGB at half exposure plus Gaussian noise;
  view-space depth limited to 5 m with 1 % noise and six circular dropouts; exact camera poses.
  The scan is 8 views on a 6.5 m circle at 1.5 m eye height, looking at the plaza centre.
- **Device tracking**: the AR session gets a random yaw + translation offset (unknown to the
  system), so process 2 has a real job: recover the map-from-device transform.
- **Two modes in one app**: "1 · Scan" (process 1) and "2 · Author in AR" (processes 2–16).
  Processes 3–16 all begin from the scene graph, so they share one workspace.
- **Variant pairs** (8/9, 11/12, 13/14) differ only in whether a human picks among options. I
  turned that into a **"Let me choose"** toggle. Process 4 and 5 (one idea vs. suggestions)
  became a "One idea / Suggestions" switch.
- **Routing**: `model_7 assign` sits at the start of processes 8–14, so I made it the router. It
  classifies a command as create_new → 8/9, use_existing → 10, edit → 11/12, remove → 13/14.
- **What model_7 sees**: process 8 gives model_7 the user pose; processes 9–14 do not. The
  intent is unknown before the call, so I pass the pose whenever "Let me choose" is off. As a
  result, the auto variants of edit and remove (11, 13) also receive it. This is the one place
  where the implementation is broader than the expressions.
- **Process 6's output**: `selected_idea_1` feeds no other process, so a selected suggestion is
  only pinned (shown in the Ideas panel and the command bar). It is not turned into a command.
- **Process 7 timing**: it starts from `scene_graph_1 + user_pose_1`, so "Place here" is enabled
  only after localisation.

## Model steps (all via `callModel()` → `claude -p --output-format json --json-schema`)
- **Provider**: one function in `server/model/provider.ts`. The CLI is spawned with
  `CLAUDECODE` unset and these flags: `--no-session-persistence --strict-mcp-config
  --setting-sources ""`. `--tools` is empty, or `Read` when there are images. Images go into a
  temp directory as files, and the prompt tells the model to Read them.
- **Validation**: output is validated with zod, then the call retries with the error appended
  (up to 2 retries). Timeouts are 120 s by default, 240 s for SVG steps, and 300–360 s for
  multi-image vision steps. On timeout the whole process group is killed.
- **JSON Schema**: zod tuples produce `prefixItems`, which the CLI rejects. I use fixed-length
  arrays instead.
- **model_1 modify** (frame enhancement): Claude looks at all frames and chooses exposure, gamma,
  contrast and denoise per frame. Deterministic code applies them, so the model decides the
  modification and code executes it.
- **model_2 extract** (monocular depth): Claude estimates a coarse 16×12 metric depth grid per
  frame, using 0 for sky. The prompt includes camera height and field of view.
- **model_3 extract** (segmentation): class-agnostic polygons, 4–16 vertices, normalised
  coordinates. Ground, paths and sky are excluded. Labels are deliberately not requested, so
  that model_4 does the labelling.
- **model_4 assign**: one image per mask, with the object crop (background greyed) and the
  context crop side by side. Labels are lowercase 1–3-word nouns. Batches of 10 run in parallel.
- **model_5 translate**: **not Claude**, because the CLI cannot take audio. It uses the browser
  Web Speech API (`web/src/model5_transcribe.ts`) behind one function, with typed text as a
  fallback. Speech ends → the request is sent automatically.
- **model_6 generate**: the prompt holds the scene graph as compact JSON plus the request. Output
  is `{title, description}` (idea) or 2–6 suggestions.
- **model_7 assign**: produces an action plan
  `{intent, assetDescription, targetDescription, placementHint, editDescription, summary}`.
- **model_8 expand**: turns the request into a 2–4 sentence visual prompt (shape, parts, colours,
  materials, real-world size).
- **model_9 generate**: Claude has no image generator, so the "reference image" is an SVG
  (512×512, 3/4 view, simple background). It is sanitised: scripts, foreignObject, event
  handlers and external hrefs are removed. Process 9 makes 3 variants, each with a "make this
  variant different" hint.
- **model_10 extract**: background removal done on the SVG: the model returns the SVG with only
  the foreground object kept.
- **model_11 translate**: image-to-3D as a composition of 4–30 primitives (box, sphere,
  cylinder, cone, torus, capsule) in metres. Code then re-bases the result to y = 0, centres it
  on x/z, computes a rotated AABB, and shrinks anything larger than 12 m to 4 m.
- **model_12 generate** (placement or pose update):
  - Placement output: position (base centre), yaw, scale, anchor node, relation, rationale.
  - Pose-update output: the same fields plus `objectId`.
  - Validation: positions are clamped to robust scene bounds ± 1.5 m and y snaps to the ground
    or to the anchor's top when the relation is "on". `objectId` must be a placed virtual
    object.
  - Option counts: 3 when a human chooses, 1 otherwise.
- **model_12 select** (removal): returns ids plus reasons. Only virtual, visible objects are
  accepted. Process 13 removes all targets; process 14 shows 1–4 candidates.
- Model roles are implemented as separate prompts; no per-role model configuration.

## Tool steps
- **tool_1 compose**: per frame, upsample the inferred grid and scale-align it to the sensor (median
  ratio over pixels where both have depth). Fill missing sensor pixels, keeping depth under 40 m.
  Back-project every 2nd pixel, then voxel-average at 5 cm.
- **tool_2 select**:
  - drop masks with normalised area under 0.0015 or over 0.6
  - drop masks with fewer than 30 pixels, or under 50 % valid completed depth
  - de-duplicate within a frame at IoU > 0.6
  - keep at most 40 masks, largest first
- **tool_3 extract**: tight crop with the outside of the polygon greyed, plus a context crop of
  3× the box size. Both are nearest-neighbour upscaled to at least 128 px.
- **tool_4 compose**: project each cloud point into every frame, with an occlusion test against
  completed depth (tolerance 8 % + 8 cm). Smaller masks win. A point gets a label if its votes
  are at least 40 % of its observations and at least 2 (or 1 if seen once).
- **tool_5 cluster**:
  - per-label Euclidean connectivity at 0.18 m
  - merge same-label fragments whose boxes, grown by 0.3 m, intersect
  - drop clusters flatter than 0.2 m (mask bleed onto the ground) and clusters below
    max(120 points, 1 % of the largest)
- **tool_6 extract**:
  - ground height = the most populated 5 cm height bin among unlabelled points
  - bounds = 2nd–98th percentiles
  - node ids `label_n`
  - relations: `on`, `above`, and `near` (3 nearest within 3.5 m)
  - the `below` and `next_to` relation types are declared but not produced
- **tool_7 match**:
  - render-and-compare: the coloured map cloud is rendered at 96×72 from candidate poses and
    compared with the live frame, normalised for brightness
  - candidates: the prior pose plus every keyframe at ±0, 30, 60° yaw
  - refinement: coordinate descent over x, z and yaw
  - height and pitch come from gravity-aligned tracking
  - runs on entering AR, on "Relocalise", and automatically after walking more than 3 m
  - the HUD shows the simulation ground-truth error, typically about 0.2 m / 1–2°
- **tool_8 execute**: a built-in library of 11 primitive-composed presets.
- **tool_8 match**: token-overlap retrieval over presets and generated assets; ties go to
  generated assets. If nothing matches, it returns an error telling the user to create one
  instead.
- **tool_9 extract**: the asset prompt is `plan.assetDescription`, falling back to `summary`.
- **tool_9 execute**: applies add, pose or remove (delete/hide) and writes a new scene-graph
  version, keeping all versions on the server. Virtual nodes get ids
  `virtual_<name>_<n>` and an AABB that accounts for yaw and scale. Relations are recomputed.
- `remove_instruction_1` (categorical) = `delete | hide`. Hidden objects stay in the graph
  (shown greyed) and can be made visible again in the Inspector's pose form.

## UI, layout, styling
- **Stack**: Vite + React 19 + TypeScript + three.js; Express + tsx; zod 4; pngjs. No UI or state
  library.
- **Look**: dark theme with an amber accent (primary actions, selections) and a blue secondary.
  System font.
- **Scan page**: capture/reconstruct buttons and a live step list (NDJSON streaming). Below it:
  - a frame browser with six layers: raw, enhanced plus parameters, sensor depth, inferred
    depth, completed depth, masks with labels
  - a crops gallery with labels
  - an orbitable point cloud coloured by rgb, label or instance
  - the scene graph
- **Author page**:
  - Centre: a full-height 3D view with a HUD for AR/Map view, point-cloud overlay, scene-graph
    labels and localisation status.
  - Right: a sidebar with tabs Commands / Ideas / Library / Scene graph / Inspector.
  - Bottom: a command bar with mic, text field and the "Let me choose" toggle.
- **Navigation**: WASD/arrows/QE to walk and turn, drag to look. Map view uses OrbitControls and
  shows a pink user arrow.
- **Run cards**: every process 8–14 run shows each design step with its output: plan, prompts,
  SVG images, mesh previews, rationale, new scene-graph version. Human-select steps appear
  inline as option lists or galleries.
- **Previews**: placement and pose options appear as translucent numbered ghosts in the 3D view
  (the hovered or selected one in amber). Removal candidates get red boxes and the selected
  object a white box.
- **Scene graph view**: an SVG node-link diagram laid out by each node's top-down (x, z)
  position. Physical nodes are green, virtual orange, hidden grey dashed. `on`/`above` edges are
  drawn bold.
- **Mesh previews**: one shared offscreen WebGL renderer turns each mesh into an `<img>`, so
  galleries don't exhaust WebGL contexts.
- **Persistence**: JSON files in `data/`. "Reset" wipes both files.

## Known limitations
- Reconstruction quality depends on Claude's coarse depth and polygons. A scan typically yields
  10–12 nodes; 1–2 can be spurious, and the picnic table is sometimes labelled "bench".
- The Claude CLI sometimes prints its final JSON result and then does not exit, or produces no
  output for minutes. The provider handles this in three ways: it resolves as soon as a complete
  `{"type":"result"}` envelope arrives on stdout, it kills the CLI's whole process group on
  timeout, and it retries. Even so, a run card can occasionally sit on one step for a few
  minutes. SVG prompts are capped at about 6000 characters because long SVGs pushed generation
  past the timeout.
- Generated "images" are SVG illustrations and the "meshes" are primitive assemblies. These are
  stand-ins for diffusion and image-to-3D models.

## Did the design remind me of a published system?
Yes. The combination reminded me strongly of **ImaginateAR** (an AI-assisted in-situ authoring
system for outdoor AR, around 2025): offline scene understanding into a scene graph, voice
brainstorming, and asset creation via prompt → image → background removal → image-to-3D, with
LLM-based placement and editing. The step sequence matches my memory of its pipeline closely.
I did not look it up.

Choices that came from that recollection rather than from the design:
- **Outdoor setting**: I made the synthetic site an outdoor park plaza.
- **Reading model steps as specific model families**: model_1 as frame enhancement, model_2 as
  monocular depth used to complete LiDAR, model_3 as class-agnostic SAM-like segmentation,
  model_4 as a vision-language labeller over object and context crops, model_9/10/11 as
  text-to-image → background removal → image-to-3D, model_8 as prompt "boosting".
- **Process 1's tool steps**: projecting 2D labels into the cloud, clustering, and extracting a
  scene graph.
- **model_7 as an action/intent planner** that routes a spoken command to create, reuse, edit or
  remove, with an LLM (model_12) producing placements and pose updates over the scene graph.

Everything else came from the identifiers and my own defaults: the auto vs. "let me choose"
toggle, render-and-compare localisation, SVG/primitive stand-ins, the UI layout, the prompts and
the validation rules.
