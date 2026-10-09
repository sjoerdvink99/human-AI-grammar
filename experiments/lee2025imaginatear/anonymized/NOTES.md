# NOTES — decisions the design did not determine

The design gives only structure: 16 processes over opaque identifiers `r1`–`r59`. It has no goal, no descriptions, no representation descriptions, no references, and no images. **Everything about meaning was inferred from roles, media, operations, and how the processes connect.**

## Interpretation of the design

* **Overall reading.** A room-scale 3D system. P1 turns posed photos into a 3D scene graph. P2 localizes the user. P3–P6 annotate and query the scene. P7–P16 edit it by hand, by voice, or through a form or menu.
* **r1** visual\* = scan photos. **r2** spatial\* = camera poses. **r3** spatial\* = sparse metric depth samples per photo.
  * r3 could also have been intrinsics. I chose sparse depth because `tool_1 compose` consumes r3 together with the model's depth r4, which suggests metric scale alignment.
* **model_1 modify** = photo enhancement. **model_2 extract** (r4) = monocular relative depth.
* **tool_1 compose** = fit the model depth to sparse depth (scale/shift plus IDW residuals), then back-project into a coloured point map (r5).
  * **r2_2** = poses after floor alignment, the "refinement" that explains the r2 version change.
* **model_3 extract** (r6_1) = 2D object regions, as boxes rather than pixel masks.
* **tool_2 select** = confidence, area, structural-class, and NMS filtering.
* **tool_3 extract** = tight crops (r7) and context crops with an outline (r8).
* **model_4 assign** (r9) = category label + description.
* **tool_4 compose** = attach labels to the 3D points inside each region (depth-gated).
* **tool_5 cluster** = merge same-label regions across views whose 3D centroids lie within 0.8 m.
  * I added a second, overlap-based merge for synonymous labels after the first run produced "tv"/"television" duplicates.
* **tool_6 extract** = object nodes, view nodes, relation edges (on / above / next_to / near), and room bounds.
* **P2 tool_7 match** = render-and-compare localization. Candidate poses are scored by projecting the graph's coloured points and comparing against a 32×24 descriptor of the query photo. **r12** = position + yaw.
* **P3 r13** = user notes. They are not fed into any prompt, because no model step's state contains r13.
* **P4/P5** = model_6 producing a single answer (r16) or a list of ideas (r17\*).
  * The P5 loop is a "speak again to refine" control. Every round is kept and the latest is highlighted.
  * **P6** selection pins an idea. Nothing in the design consumes r18, so it is only displayed.
* **P7.** tool_8 execute = objects in the user's view and within 6 m (r19). Human picks one (r20), then clicks a floor target and sets a rotation (r21, instruction spatial). tool_9 execute applies it.
  * The support height is computed automatically, so dropping onto a table puts the object on top.
* **tool_9** is one "scene engine" with `extract` (command record → object description) and `execute` (apply an op, bump the graph version, recompute relations).
  * **r22** (visual) is the three.js render of the graph that results.
* **P8 / P9** = add a generated object. The steps are expand prompt → generate image → extract foreground → image-to-3D → place. P9 generates 3 variants plus 3 placements, each chosen by the user.
* **P10** = move an existing object. tool_8 match resolves which one (r41). model_12 proposes 3 placements and the user picks.
* **P11 / P12** = numeric edit op(s) on an object (translate, rotate, scale, colour); automatic, or 3 alternatives to choose from.
* **P13 / P14** = model_12 select over objects with an action (remove / duplicate / rotate90 / drop_to_floor / edit); all matches, or candidates plus a human pick.
* **P15** = click an object in the render, edit a property form (record), apply.
* **P16** = click an object, choose from an action menu (categorical), apply.

## Deviations forced by the environment

* **model_5 translate (audio→text)** uses the browser Web Speech API, because the Claude CLI cannot transcribe audio. It lives behind `startTranslateSpeech()`. Where speech is unavailable, a typed text field stands in, which strictly makes it a language instruction rather than audio.
* **model_9 generate** produces **SVG** (Claude cannot emit raster images). sharp rasterises it so that model_10 and model_11 receive real images.
* **model_10 extract** (background removal) is Claude rewriting the SVG with the background removed, looking at the rendered PNG.
* **model_11 translate** (image→3D) is Claude producing a composition of box/cylinder/sphere/cone primitives in meters.
* **model_1 modify** is Claude choosing enhancement parameters (brightness, saturation, contrast, gamma, sharpen), which are then applied deterministically. The model does not output pixels.
* **model_2 depth** is a 16×12 relative-depth grid from Claude. Metric accuracy comes from the sparse-depth correction in tool_1.
* **Input data.** No capture device is available, so a **procedural demo room** rendered with three.js in the browser stands in for the scanner. It yields 6 photos, exact poses, and ray-cast sparse depth (32×24). It also produces query photos with known ground-truth poses for P2. Custom scans can be uploaded as photos + `scan.json`.
* **Model images** are passed as file paths. The CLI reads them with its `Read` tool (`--tools Read --add-dir data`).
* **JSON Schema.** The CLI's `--json-schema` validator rejected tuple forms (both draft-7 array `items` and 2020-12 `prefixItems`). Tuples are sent as fixed-length arrays and zod validates the exact shape. One retry with the error message is made on invalid output.

## Choices about how processes come together

* **One application, six tabs:** Scan & locate (P1–P2), Ask (P4–P6), Notes (P3), By hand (P7), Voice command (P8–P14), Inspect (P15–P16).
* **Voice-command routing.** The design shows P8–P14 as separate processes starting from different audio identifiers. I put them behind one speech input:
  * `model_7 assign` classifies the intent: add → P8/P9, move → P10, modify → P11/P12, act_on_set → P13/P14.
  * A "Let me choose between options" toggle picks the human-in-the-loop variant. P10 always offers choices, as in the design.
* **User pose in model_7.** The user pose r12 is passed to model_7 whenever it exists. In the design it is only in model_7's state in P8. Because routing happens inside model_7, the process isn't known before the call.
* **Version gates are not enforced.** P11–P16 formally start from `r10_2`, but they are enabled as soon as a graph exists. P7–P10 stay available after edits. The graph version and history are shown in the header and the outline. Every version is kept on disk (`data/graphs/r10_<n>.json`); there is no revert UI, because the design has no revert step.
* **P2 is required before P7.** P7 is disabled until r12 exists. P8–P10 do not require it.
* **Model outputs are committed automatically where no human step follows** (P8, P11, P13), as the design shows. Where a human step follows, options appear as cards or lists and as dashed "ghost" previews in the 3D view.

## Layout, styling, interaction

* **Three columns:** process panels on the left (380 px), the 3D view in the centre, and on the right the scene-graph outline (objects with relation edges), selected idea, notes, and a model-call log.
* **3D view:**
  * Orbit controls and a toggle for the coloured point cloud.
  * Scanned objects are drawn as point clusters inside translucent coloured boxes. Generated objects are drawn as primitive meshes.
  * Labels use CSS2D.
  * Colour coding: candidates (r19, highlighted by model_12) are green, the selection is pink, placement/edit options are purple dashed ghosts, and the user is a blue sphere with a view frustum.
  * A "My view" button jumps to the localized viewpoint.
* **Speech UI:** "🎤 Speak" toggles recognition, the interim transcript is shown live, and there is a "type instead" fallback.
* **Pipeline transparency:** every flow shows its design steps live (e.g. `model_8 expand~`), the command record, the expanded prompt, and the generated plus foreground images side by side (the foreground on a checkerboard).
* **Model prompts:** one prompt and one zod schema per operation, in `server/models.ts`. The scene graph is serialised as a compact text table (id | label | description | position | size | yaw | colour, plus relations).
* **Numbers chosen:**
  * 6 scan views at 640×480, 60° vertical FOV, camera height 1.5 m.
  * 8-px back-projection stride.
  * Cluster radius 0.8 m.
  * Relations: next_to < 0.35 m gap, near < 0.8 m gap, on = within 0.2 m of the top surface.
  * P9/P10/P12 offer 3 options; P5 asks for 4 ideas.
  * Up to 4 concurrent model calls.

## Stack and libraries

* Node 20, Express 5, TypeScript (tsx), zod 4 (validation and JSON Schema), sharp (image ops), multer (uploads).
* Vite 6, React 19, three.js (OrbitControls, CSS2DRenderer).
* playwright-core is used only for the e2e walkthrough.
* State is in memory, mirrored to `data/state.json`. There is a single scene per server.

## Verification

* `npm run typecheck` and `npm run build` pass. `npm test` passes 7 unit tests of the deterministic tools.
* Against the running app:
  * **P1** reconstructs the demo room in about 1¾ min. The sofa, coffee table, armchair, TV stand and plant land within about 0.1–0.2 m of their true positions.
  * **P2** localizes within about 0.3 m and 5° on four random query photos.
* All 16 processes were exercised end to end (UI for P1, P2, P7 and P9; HTTP API for the rest). Every transformation was reachable.
* **Known weaknesses:**
  * Labels vary between runs (e.g. the bookshelf was labelled "wardrobe" and "door").
  * Wall decorations become objects.
  * Image generation in P8/P9 takes 1–3 minutes.

## Did the design remind me of a published system?

Yes, in parts. **Process 1** strongly resembled open-vocabulary 3D scene-graph construction pipelines, specifically **ConceptGraphs** (Gu et al., 2023). That pipeline segments posed RGB-D frames with a 2D segmenter, labels crops with a vision-language model, fuses the masks into 3D, merges instances across views, and builds a graph of objects with spatial relations. HOV-SG and similar 3D scene-graph work came to mind too.

The **editing half** (voice commands → interpret → generate an image of a new object → remove background → image-to-3D → place in the room, with human choice among variants) reminded me of LLM-driven AR/VR interior-editing research in general. I could not tie it to one specific paper with confidence.

Choices that came from that prior knowledge rather than from the design:

* Reading P1 as "segment 2D → crop → label crops with a VLM → lift to 3D → merge instances across views by 3D proximity and label → extract a graph with relation edges" (ConceptGraphs-style). This includes the paired tight + context crop for labelling (r7/r8) and the "on / near" relation vocabulary.
* Reading r10 as a 3D *scene graph* that also carries camera-view nodes and point geometry per node.
* Reading model_10 extract → model_11 translate as background removal followed by single-image-to-3D. That is the usual text→image→3D asset chain.
* The render-and-compare localization in tool_7 is a generic technique, not taken from a specific system.

Everything else (the demo room, the prompts, the UI layout, the intent routing, the SVG/primitive substitutions, the numbers) is my own choice.
