# NOTES — decisions the design did not determine

The design gives only the four expressions. It has no goal, no description, no process
descriptions, no representation descriptions, no references and no images. Everything below is my
interpretation or choice.

## Interpretation of the system
- I read it as a system that turns a **texture image into tactile surface relief** on a 3D model
  for fabrication. `texture_prompt` is an *instruction visual*: an example image, not text.
  A "modified VAE" maps texture images to heightfields. The mesh is displaced by
  heightfield × magnification. "Magnification" means the maximum displacement in mm.
- `colored_mesh` = the prepared mesh with the texture projected on as vertex colours. It is shown
  to the user, and a summary of it (size, vertex count, fraction covered) goes into the generation prompt.
- `comparison_preview` = original and stylized meshes side by side, sharing one camera. I show the
  normalized original (same shape as `mesh_1`, in the same frame) so the two line up.
- Process 3's loop ends back at `prepared_mesh_1`. I implemented this as a new *version* of the
  prepared mesh after every round. All versions are kept, and you can revert to any of them. Process 2 always
  starts from the unstyled prepared mesh (it continues from process 3 only through `vae_weights`).
  Processes 3 and 4 use the latest version.
- `segments` are computed once, on the unstyled prepared mesh. Displacement does not change the topology, so the
  same face→segment map stays valid in every round.
- `magnification` sits in the state before `[model generate]` but does not change the heightfield.
  It is carried forward to the displacement step only. Moving the magnification slider after
  generating re-runs only `[tool_1 modify]`, live, without regenerating.

## Model steps (Claude Code CLI, `server/llm.ts callModel()`)
- **[model train]**: there is no real VAE, and the model must be the Claude CLI. So "training" fits the
  numeric weights of a parametric decoder head described in `modified_vae` (luminance weight, edge
  weight, local-contrast weight, blur radius, contrast, bias, gamma). Each epoch is one model call.
  The model sees the spec and every training pair as 16×16 digit grids, plus the earlier epochs'
  weights and losses. Code clamps the proposed weights to their ranges and scores them (MSE of the
  decoder against the reference heightfields). The best epoch wins. 2 epochs by default (1–4 selectable).
- **[model generate]~**: prompt = texture name, mean colour, 24×24 luminance grid, the trained
  weights, the decoder baseline those weights produce for this texture, and the colored-mesh summary.
  The texture PNG is also written to a temp file and the CLI may look at it with its `Read` tool
  (`--allowedTools Read`). Output = JSON `{description, heightfield: 32 strings of 32 digits 0–9}`,
  seamlessly tileable. Validation: exact shape, digits only, not flat. If validation fails, the call is
  retried once with the error appended. In the UI: spinner while running, Regenerate button, error + Retry.
- No human review step comes right after generation (the design goes straight to `[tool_1 modify]`),
  so the heightfield is applied at once. It stays visible, and you can regenerate or revert.
- Training-call tools are disabled (`--allowedTools ""`).

## Tools
- tool_1 normalize: weld vertices, centre at the origin, scale the largest dimension to 100 mm, compute normals.
- tool_2 expand: midpoint 1→4 subdivision (shape preserving) until there are ≥ 60k faces (cap 260k).
- tool_3 colour: triplanar projection (normal-weighted, power 4); one texture tile = 20 mm.
- tool_1 displace: along vertex normals, with the same triplanar mapping and Catmull-Rom sampling of the
  32×32 grid, height 0..1 × magnification. Per-segment displacement uses the *original* surface
  normals (stored as `baseNormal`) so repeated rounds do not compound. Segment borders get a
  fractional weight (the share of a vertex's faces that lie in the segment).
- tool_3 decompose: region growing over face adjacency (normal within 50° of the seed and 30° of the
  neighbour). Small regions (< 1.5 %) are merged into the neighbour they share the longest border with,
  down to at most 12 segments. Decompose runs automatically when tab 3 opens with a prepared mesh.
- tool_1 execute: binary STL download.

## Data and formats
- The training set is procedurally generated (`scripts/make-training-set.ts`): 6 tileable 128×128 pairs
  (bricks, dots, waves, weave, cobbles, ridges). The textures are deliberately not luminance-equals-height
  (e.g. light mortar is recessed). There are 3 extra prompt textures (scales, wood, checker). Users can add
  pairs and upload their own textures and meshes (.stl/.obj).
- Sample meshes: rounded cube, sphere, vase (lathe), torus knot, torus.
- Persistence: `data/vae_weights.json` and the edited `data/modified_vae.txt`. Everything else is in browser memory.

## UI / stack
- Vite + React + TypeScript + three.js (plain, no r3f). Express backend run with tsx. Unit tests use node:test.
- Three tabs: 1 Train, 2 Stylize whole model, 3 Stylize segments (processes 3 and 4 share the tab;
  "Preview & export" is its last section). The app opens on tab 1 if there are no weights yet.
- Workspace layout: a vertical step list on the left. Each step shows its status and its grammar operation
  in monospace. A large 3D viewer is on the right. Warm neutral palette with a terracotta accent.
- `modified_vae` is edited in a dark monospace textarea (no real syntax highlighting).
- `vae_weights` is shown as bars inside each weight's allowed range, with the loss underneath.
- Heightfields are shown as grayscale images, tiled 2×2.
- Segment selection: click the model (raycast) or use the coloured segment list; the selected segment is highlighted.

## Verification done
- `tsc --noEmit`, `vite build`, and 5 unit tests all pass.
- I ran a real training run (2 epochs, ≈60 s) and a real heightfield generation (≈20 s) through the CLI.
- A headless Chromium walk-through covered: loading the vase, normalize, subdivide, picking bricks,
  Stylize, the comparison view, STL export, then tab 3: segment, click to select, dots, Apply, preview, STL export.
  Every transformation in all four processes was reachable.

## Did the design remind me of a published system?
Yes. With "modified VAE", training images + reference heightfields, texture *image* prompts,
magnification, segment-wise stylization and export for fabrication, it strongly resembled
**TactStyle** (Faruqi et al., CHI 2025, MIT CSAIL). As I recall it, TactStyle stylizes 3D models with
tactile properties taken from a texture image: a fine-tuned image-generation model produces a
heightfield, and the heightfield displaces the model's surface. It builds on **Style2Fab**
(same group), which uses mesh segmentation to stylize segments selectively. I did not look anything up.

Choices that came from that recollection rather than from the design:
- Reading the system as *tactile* stylization for 3D printing: displacement in mm, STL export, and "magnification" as relief amplitude.
- Treating `colored_mesh` as the texture applied to the mesh's appearance (visual stylization)
  alongside the geometric heightfield.
- Treating `[tool_3 decompose]` as functional/geometric mesh segmentation in the Style2Fab spirit
  (my algorithm is a simple normal-based region grower, not theirs).
- The vocabulary in the UI ("texture → tactile relief") and the training data being texture/heightfield pairs.
Everything else (the parametric decoder trained by an LLM, digit-grid heightfields, triplanar mapping,
subdivision strategy, layout) is my own choice, forced by having only the Claude CLI as the model.
