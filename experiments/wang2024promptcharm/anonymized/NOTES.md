# NOTES — decisions the design did not determine

The design has nine processes with only anonymous identifiers (`r1`…`r46`) and actors. It has no name, goal,
description, process descriptions, representation descriptions, references or images. So everything below,
including what the application is *for*, is my choice.

## What the system is
- **Domain:** a text-to-image prompt workbench. I inferred this from the structure: a model rewrites an
  instruction (r1→r2); a second model *generates* a visual plus a number (r3, r4); a tool extracts a
  *collection* of numerics from that, which another tool turns into a visual (r5*, r7); there's a prompt-record
  database (r9) mined into a table and a list of terms (r10, r11); keywords get weights (r34); spatial region
  editing (r40); and a version history (r8*).
- **Images (r3/r24/r35):** no image model is available, so model_2 draws **SVG illustrations** through the
  Claude CLI. The seed (r4) is passed to the model as a "variation seed" and recorded. It's a hint, not a
  guarantee of reproducibility.
- **Attention maps (r5*):** the generator must tag every SVG element with `data-k="i,j"` (the indices of the
  keywords it depicts). tool_3 renders the SVG once per keyword with only that keyword's elements visible, on a
  32×32 canvas, and uses alpha coverage as the map. This runs in the browser, since it needs a renderer.
- **r6:** "alignment", the share of keywords that cover at least 1% of the image.
- **r7:** one heat-map thumbnail per keyword, coloured on a dark-purple→orange→yellow ramp and normalised per map.

## Representation contents (all inferred)
- r1: the user's rough idea. r2: a comma-separated keyword prompt with the subject first. Validation: 2–14 keywords.
- r8 record fields: id, version, parentId, origin (`generate` / `regenerate` / `reweight` / `region-edit`),
  rawPrompt, prompt, weighted keywords, svg, seed, attention, alignment, heatmaps, attentionStale, note.
- r9: 40 hand-written prompts in `data/prompts.json`. Their SVG images were generated once with model_2
  (`npm run seed`, seed 7). r9 isn't extended with the user's own generations.
- r10: columns modifier / category / frequency. A modifier is any keyword after the first. The category comes
  from a regex lexicon (medium, style, lighting, colour, composition, mood, detail).
- r11: up to 36 modifiers, at most 6 per category, ranked by frequency.
- r13/r14 "embeddings": no embedding model is available, so model_2 scores each term on 12 **named visual axes**
  (realism, painterly, graphic/flat, brightness, warmth, saturation, contrast/drama, detail, calm, fantasy,
  vintage, futuristic), each from 0 to 1. r13 is shown as bars. Vectors are cached in server memory per term.
- r15: the 6 most cosine-similar modifiers ("Similar"). r16: the 6 least similar ("Contrasting").
- r17 / r23 → `tool_1 modify`: if r12 is in the prompt, r17 replaces it; otherwise it's appended. r23 keywords
  are appended. These edits go into the **prompt editor draft**, not the stored r2. The next Regenerate turns the
  draft into r2_2. That matches the design, where processes 3 and 4 end with r2_1 unchanged and process 5 is
  the step that produces r2_2.
- r18: comma-separated search terms. Matching is substring (+2) or word overlap (+0.5 per word), top 24.
- r22: the chosen database prompt, split into keyword chips.
- r29: a keyword clicked in the attention panel. tool_4 match: cosine between maps, threshold 0.3 → r31.
  r32: the image dimmed, the selected map overlaid, and dashed outlines (≥50% of max) for each overlapping keyword.
- r33/r34: keyword chips plus a weight slider from 0.3 to 2.0 (default 1.5). Weights are sent to model_2 as
  "(weight 1.5)" next to the keyword. The current seed is reused.
- r40: a rectangle dragged on the image, in 512×512 SVG coordinates. r41: free text. model_3 returns the full
  SVG and is told to change only the region. This is instructed, not verified.
- After a region edit (process 8), the design has no extract step, so the new version keeps its parent's
  attention maps and is badged "maps were computed for the image before the region edit".
- r42: checkboxes on history versions, plus facet toggles (image / prompt / attention). r46: a PNG board with
  one column per version, which can be downloaded.

## Model prompts and provider
- One function `callModel()` (`server/llm.ts`) spawns `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …`
  with `CLAUDECODE` removed, and pipes the user message on stdin. Per-role model overrides: `MODEL_1`, `MODEL_2`,
  `MODEL_3`, `CLAUDE_MODEL`.
- `callModelJson()`: pulls the JSON out of the reply, validates it with zod plus a semantic check, and retries
  once with the error fed back to the model.
- model_1 (refine), model_2 (generate SVG; translate terms to axis vectors) and model_3 (region edit) each have
  their own system prompt (`server/models.ts`). model_2's two operations share the role but use different prompts.
- SVG validation: it must contain `data-k` tags, indices must be in range, the subject (index 0) must be tagged,
  and size must be under 120 KB. Sanitisation strips `<script>`, `<foreignObject>`, `on*` handlers and external
  hrefs. Width and height are fixed at 512. Images are only ever rendered through `<img src="data:…">`.

## Interaction and triggers (the design gives none)
- Process 1 runs end to end on "Refine prompt & generate". There's no human review between refinement and
  generation, because the design has no human step there.
- Process 2 runs automatically when the page loads.
- Process 3 starts when the user clicks a keyword chip under the prompt or a modifier chip.
- Process 5's Regenerate has a "keep seed" checkbox (on by default).
- Every round of processes 5, 7 and 8 is appended to the history, so all versions stay available. Clicking a
  version makes it current.
- Generative steps show a spinner and status text in the header. Errors appear there and can be dismissed.

## Layout, styling, libraries
- Three columns. Left: idea, prompt editor, and tabs (Modifiers / Prompt database / Keyword weights). Centre:
  image and keyword attention. Right: history and compare. Below 1150 px it collapses to one column.
- Plain CSS, a neutral stone palette with a violet accent, and system fonts.
- Stack: Node 20, Express 5, zod, React 19 + Vite + TypeScript, Vitest, and Playwright (only for `scripts/e2e.ts`).
- Persistence: the history and draft are saved to `localStorage`. The database is a JSON file. No server-side
  user state apart from the term-vector cache.

## Verification
- `npm run typecheck`, `npm test` (17 tests) and `npm run build` all pass.
- `scripts/e2e.ts` ran all nine processes in headless Chromium against the real CLI. Every transformation was
  reachable and there were no errors. Screenshots are in `docs/screens/`.

## Resemblance to a published system
Yes. The structure strongly reminded me of **PromptCharm** (Wang et al., CHI 2024: "PromptCharm: Text-to-Image
Generation through Multi-modal Prompting and Refinement"). That's a Stable Diffusion prompt tool with automatic
prompt refinement, a modifier explorer mined from a large prompt database (DiffusionDB), cross-attention
visualisation per token, attention re-weighting, inpainting-based image editing, and a version history for
comparison. I didn't look it up, and my memory of its details may be imperfect.

Choices that came from that recollection rather than from the design:
- Reading the whole design as a text-to-image prompt tool. The design itself never mentions images of anything
  or prompts.
- Treating model_1 modify as automatic prompt refinement into a "subject, modifiers" keyword prompt (I recall
  PromptCharm using a Promptist-style refinement model).
- Treating r5* as per-keyword attention maps, r7 as their heat-map visualisation, and process 6 as inspecting
  one token's attention on the image.
- Treating r9 as a prompt database like DiffusionDB, and processes 2/3/4 as modifier mining, similar-modifier
  recommendation via embeddings, and image search to borrow keywords.
- Treating process 7 as keyword attention re-weighting, including the "(keyword:1.5)" emphasis convention.
- Treating process 8 as region-based inpainting, and r8* as a version history whose versions can be compared (process 9).

Choices that were mine and not taken from that system: SVG as the image medium, keyword tags as the source of
"attention", named-axis vectors in place of text embeddings, the "similar vs. contrasting" split for r15/r16,
the alignment score for r6, the map-overlap matcher for tool_4, and the comparison board for r46.
