# NOTES — decisions the design did not determine

The design gave only nine expressions: no name beyond "System X", no goal, no descriptions, no
representation notes, no references, no images. Everything below is my choice.

## Stack and infrastructure
- **Stack**: Vite + React 19 + TypeScript client; Express 5 + TypeScript server run with `tsx`; `zod` for
  validation; `vitest` for tests. Plain CSS, no UI library.
- **Model provider**: Claude Code CLI behind `callModel()` (`server/model/provider.ts`): `claude -p
  --output-format json --no-session-persistence --tools "" --system-prompt … --json-schema …`, prompt on
  stdin, `CLAUDECODE` removed, run in an empty temp directory so no project context leaks in. The
  output is read from `structured_output` and validated again with zod. I strip `$schema` from the
  generated JSON Schema because the CLI's validator rejected the 2020-12 URI.
- **Persistence**: version history, current version, and prompt drafts in browser `localStorage`.
  Modifier embeddings cached on disk in `server/data/cache/embeddings.json`. No database.
- **Per-role model override** through env vars `MODEL_1/2/3` or `CLAUDE_MODEL`.

## Model roles (and how I worked around having no image model)
- **model_1 modify (prompt refinement)**: Claude rewrites the rough idea as "subject, modifier, …". It
  gets the gallery's top-40 popular modifiers as optional hints. Output `{prompt}`, max 600 chars,
  normalised to comma-separated segments.
- **model_2 generate (text→image + cross-attention)**: no diffusion model was available (no torch, no
  API key), so Claude draws a 512×512 **SVG** and, for every word token (indexed by the server's
  tokenizer), returns 0–4 weighted ellipses saying where that token shaped the picture. That list is
  `cross_attention`. This is the biggest deviation from what the design probably assumes: the
  "attention" is the model's self-report, not an internal attention tensor.
- **model_2 with attention_factors (process 7)**: the factors are passed as text instructions
  ("make *fox* much more prominent, factor 2.5") and the image is re-drawn; the model reports new
  attention. I do not alter the reported attention in code.
- **model_2 translate (embeddings, process 3)**: Claude, prompted as the "text encoder", scores each
  modifier on 16 named style axes (realism, painterly, digital, line work, cartoon, detail, lighting
  drama, warm, cool, dark, fantasy, sci-fi, vintage, soft, camera, quality-booster) → 16-d vector.
  I kept it under the `model_2` role because the design assigns it to model_2.
- **model_3 modify (inpainting)**: Claude gets the current SVG, the mask bounding box, and the
  instruction and returns a whole SVG; `compositeInpaint()` keeps the original outside the mask
  (SVG `clipPath` from the painted cells, with ids prefixed to avoid collisions). So the mask constraint
  is enforced in code. Inpainting does not produce new attention; the new version carries the
  parent's attention and shows a "from parent version" badge.
- **SVG safety**: model SVG is sanitised (scripts, `foreignObject`, event handlers, external hrefs
  removed; size forced to 512) and always displayed via `<img src="data:…">`, which does not run scripts.

## Deterministic tools
- **Tokenizer**: Unicode word tokens (`[\p{L}\p{N}][\p{L}\p{N}'’-]*`); punctuation is not a token.
- **tool_3 extract**: ellipses are rasterised onto a 16×16 grid with a soft Gaussian-like falloff;
  each map is normalised to max 1; token_saliency = each token's share of total raw attention mass.
- **tool_4 match (related tokens)**: cosine similarity between attention maps, threshold 0.6, top 4,
  ignoring tokens with no attention.
- **tool_2 extract / tool_1 select**: modifiers are the comma-separated segments after the first
  (subject); frequency = number of entries containing it; popular = top 60 with ≥3 occurrences.
- **tool_1 match (process 3)**: cosine over embeddings, 6 most similar and 6 least similar.
- **tool_1 match (process 4)**: entries ranked by how many query modifiers they contain (substring
  match allowed), top 24.
- **tool_1 modify**: process 3 replaces the selected segment in place (appends if not found);
  process 4 appends chosen modifiers, skipping duplicates.
- **DiffusionDB entries**: I did not download any dataset. `scripts/build-db.ts` produces 400 synthetic
  gallery prompts from lists of subjects and typical modifiers, skewed so some modifiers are much more
  popular. The modifier list includes the "by <artist>" style tags that are common in public prompt
  galleries. Thumbnails are procedural SVGs (palette picked from modifier keywords, shapes from the seed),
  not real generated images.

## Layout and interaction
- Three columns: left = Describe (idea → *Refine & generate*, editable prompt with modifier chips),
  Swap modifiers (process 3, plus the collapsible frequency table from process 2), Explore styles
  (process 4); centre = current image with tabs *Explain & tune* (processes 6 and 7) and *Inpaint*
  (process 8); right = version list and *Compare* (process 9). Single column below 1100 px.
- Process 1 runs refine and generate in one go (no human step between them in the design). After that the
  refined prompt is in an editable textarea. The *Regenerate* button (process 5) only appears once an
  image exists, so every first image goes through model_1, as in the design.
- Processes 3 and 4 only edit the prompt draft; the user regenerates through process 5. An "edited"
  badge marks a draft that differs from the current version's prompt.
- Process 3 trigger: clicking a modifier chip under the prompt. The lists show cosine scores; clicking
  one replaces the modifier.
- Process 4: query chips with autocomplete from popular modifiers. Hovering a thumbnail shows its
  prompt (hovered_example → inspected_example_prompt). Because the pointer leaves the thumbnail on the way
  to the checkboxes, **clicking pins** an example so its modifiers can be ticked. Pinning is my addition.
- Process 6: hovering a word in the saliency view draws that token's heat map over the image
  (transparent→blue→yellow→red, multiply blend). Related tokens get a dashed outline, and a caption
  explains the result.
- Process 7: clicking words selects them (underlined). Each gets a 0–3× slider with default 1.5×.
- Process 8: a 32×32 brush mask painted on a canvas over the image. Alt-drag erases, a brush-size slider
  and *Clear mask* are provided, and a text field holds the inpainting prompt.
- Process 9: tick 2–4 versions, then *Compare* opens a modal with one column per version: image, prompt
  with segments added since the first version in green and removed ones struck through, factors or
  inpaint instruction, and a compact saliency view (comparison_explanations).
- **Version records**: every image is kept with kind (generated / prompt edit / attention / inpaint), its
  parent, prompt, SVG, attention, and saliency. Clicking a thumbnail makes it current, which also acts as
  revert. *Start over* clears everything.
- Loading: spinner text per step plus an overlay on the image. Errors appear inline and can be dismissed.
  There is no streaming because the CLI JSON mode returns whole results.
- Styling: light neutral palette, one blue accent, saliency shown as tomato-red highlight intensity.

## Verification done
- `npm run build` (tsc + vite) passes; `npm test` passes 9 unit tests for the tool steps.
- All server endpoints were called against the real CLI: refine took ~3 s, generate ~30 s, reweighted
  generate returned a visibly larger "fox" region, embeddings + match ~20 s on a cold cache, and inpaint
  ~27 s returned a composited SVG. The built UI is served at `/`. I did **not** drive the React UI in a
  browser. The interactive parts (hover heat maps, brush mask, compare modal) are type-checked and
  built but not tested by hand.

## Did the design remind me of a published system?
Yes. The combination strongly resembles **PromptCharm** (Wang et al., CHI 2024): a "multimodal prompt
engineering" tool for Stable Diffusion with Promptist-style prompt refinement, DiffusionDB modifier
exploration, cross-attention visualisation (DAAM-like), attention re-weighting, inpainting, and version
comparison. I did not look it up. Choices that came from that recollection rather than from the design:
- Reading `model_1 modify` as a Promptist-like refiner that appends popular quality and style modifiers.
  I put that behaviour in the model_1 system prompt and passed in popular modifiers.
- Reading `diffusion_db_entries` as the DiffusionDB prompt gallery and making my synthetic entries look
  like it, with "subject, modifiers…", "trending on artstation", "by greg rutkowski" and similar.
- Reading `cross_attention` / `attention_maps` / `token_saliency` as per-token cross-attention heat maps
  overlaid on the image (DAAM-style), and rendering the saliency view as the prompt text with highlighted
  words.
- Reading `attention_factors` as per-token emphasis weights like prompt-to-prompt re-weighting, with
  sliders above and below 1.
- Reading process 3 as "embed modifiers with the image model's text encoder and offer similar or
  dissimilar alternatives". The design does say `model_2 translate`, but I knew the intent was the
  CLIP text encoder of the diffusion model, so I kept the role on model_2.
- The overall three-area layout (prompt editing, image with explanations, version history) is my
  general recollection of that kind of tool, not a copy of any specific figure.
