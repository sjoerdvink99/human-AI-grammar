# NOTES — decisions the design did not determine

`design.json` gave only three expressions: no name meaning, goal, description, process descriptions,
representation descriptions, references or images. Everything below was my choice.

## Interpretation of the representations
| id | design type | what I decided it is |
|---|---|---|
| r1 | artifact visual | a user-uploaded reference image (PNG/JPEG/WebP/GIF) |
| r2 | artifact spatial | object layout: labelled bounding boxes, normalised 0–1 (`{label,x,y,w,h}`), 3–15 objects, max 24 kept |
| r3 | artifact spatial | coarse region map: labelled polygons (3–12 points each, 3–10 regions) covering the frame |
| r4 | instruction language | free-text design brief (required, ≤2000 chars) |
| r5 | instruction record | settings `{variations 1–4 (default 3), style, palette, mood, structureStrength loose/balanced/strict}` |
| r6 | instruction language* | keyword chips the user adds/removes |
| r7 | instruction language* | one expanded description per variation, written as comma-separated phrases |
| r8 | instruction language* | final prompts composed by a fixed template: `expansion \| brief \| style \| palette \| mood \| keywords \| structure adherence` |
| r9 | artifact visual* | generated images — **SVG**, because the only allowed model backend (Claude Code CLI) cannot output raster images |
| r10 | selection record | `{imageId, keywords[]}` — the picked variation plus the phrases of it the user ticks |

- Overall framing ("structure-preserving image variation studio") was inferred from the shape: extract two spatial
  structures from an image, then generate images conditioned on them plus prompts.
- `model_2 extract` receives r2 (labels) as context because r2 is in its preceding state.
- `[tool expand]` was interpreted as deterministically adding the selected image's phrases to the keyword list.
  The candidate phrases are the selected variation's r7 expansion split on commas/semicolons (≤10 words each).
- `[human modify]` produces r4_2 and r5_2; the brief and settings are always editable fields, and keywords stay editable too.
- r1 is passed to model_3 only in the first round (process 2), because in process 3's loop r1 is not in the state.
  model_4 never sees r1 — only r2, r3 and the composed prompt — matching the states in the design.
- The loop's stop condition was unspecified: it repeats until the user stops; every round is kept and shown in
  "Earlier rounds" with its brief/settings/keywords, thumbnails, and a "Load these instructions" restore button.
- Selection is only possible in the latest round (the design selects from the r9 in the current state).

## Triggers
- Process 1 starts automatically on upload; process 2 on "Generate"; process 3's tool expand on
  "Add to keywords"; the loop closes on "Generate round N". A "Retry extraction" button appears if process 1 fails.

## Model prompts (server/pipeline.js)
- model_1: "object-layout detector", returns `{"objects":[…]}` for 3–15 salient objects.
- model_2: "coarse scene segmenter", returns `{"regions":[…]}`.
- model_3: "creative prompt writer for structure-preserving image generation", N distinct one-line interpretations of
  8–16 comma-separated phrases that refer to objects/regions by label; returns `{"expansions":[…]}`.
- model_4: "image generator that renders images as a single self-contained SVG", given canvas size (768 wide,
  reference aspect), boxes, polygons, a structure-strength sentence and the prompt; no text, scripts or external refs.
- Model calls parse JSON tolerant of fences/prose, validate with the schemas, and retry once with the error message.

## Generative-output handling (`~`)
- Async jobs with a status stage polled every 1.5 s; spinner text names the model step.
- model_4 runs once per prompt in parallel; images appear as each finishes (shimmer placeholder while pending,
  error text if one fails). Regeneration = "Generate" again.
- SVG is sanitised (scripts, foreignObject, event handlers, external hrefs removed) and shown via `<img src="data:…">`.

## Stack, data, layout, styling
- Node 20 + Express 4 (only dependency); vanilla HTML/CSS/ES modules, no build step; `node:test` unit tests.
- Provider swap point: `callModel()` in `server/provider.js` (`claude -p --output-format json --append-system-prompt …`,
  `CLAUDECODE` removed; image steps get `--allowedTools Read --add-dir <upload dir>`, text steps have tools disallowed).
- Persistence: in-memory sessions mirrored to `data/sessions/<id>.json`; uploads in `data/uploads/`; session id in URL hash.
- Upload transport: base64 data URL in JSON (25 MB limit); client reads natural width/height.
- Layout: three panels — Reference & structure (image with toggleable SVG overlay of boxes and regions, label chips),
  Instructions (brief, settings grid with a Loose/Balanced/Strict segmented control, keyword chips), Variations (gallery
  cards with collapsible expansion + composed prompt, Select button, selection panel with checkable phrases, round history).
  Responsive collapse to 2 and 1 columns. Click-to-zoom dialog.
- Styling: light neutral background, white rounded panels, single indigo accent, newly added keywords shown in green.

## Verification
- `npm test`: 9 unit tests pass (validators, compose, tool expand, SVG sanitiser, JSON parsing).
- End-to-end run against the live server and Claude CLI with a synthetic house picture: process 1 (model_1 6.5 s,
  model_2 9.6 s) produced sensible boxes and polygons; process 2 produced 2 expansions, composed prompts and 2 SVGs
  (~50–60 s each); select + tool expand merged a keyword; loop round 2 generated, round 1 retained.
- The browser UI was checked for syntax and static serving, but not clicked through in a real browser.

## Did the design remind me of a published system?
Somewhat. Extracting spatial structure (layout/regions) from a reference image with separate models, then generating
images conditioned on that structure plus expanded text prompts, resembles **ControlNet-style conditioned generation**
(edge/depth/segmentation maps from a preprocessor feeding a diffusion model) as used in design-ideation tools for
interior/architecture redesign, and the "pick an output, harvest its keywords back into the prompt, iterate" loop
resembles prompt-exploration tools such as **Promptify** / **Opal**-style keyword suggestion interfaces. I could not
identify one specific paper with certainty.
Choices that came from that background knowledge rather than the design: reading r2/r3 as layout boxes and segmentation
regions (conditioning maps), the "structure strength" setting (analogous to ControlNet conditioning scale), interpreting
r6 as keyword chips and tool expand as adding phrases from a liked result back into the keywords, and the example
placeholder brief (room redesign).
