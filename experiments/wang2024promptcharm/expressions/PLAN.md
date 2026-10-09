# PLAN — System X

The design (`design.json`) has 9 processes and no goal, descriptions, representation notes,
references, or images. Everything below that is not a literal mapping of an expression is a
default I chose (the experiment asks me to take my own recommendations and keep going).

## Stack (empty repo → minimal stack)

| Concern | Choice |
| --- | --- |
| Frontend | Vite + React 18 + TypeScript, plain CSS |
| Backend | Node 20 + Express + TypeScript, run with `tsx` |
| Validation | `zod` for every model output and request body |
| Tests | `vitest` for the deterministic tool steps |
| Model provider | Local Claude Code CLI (`claude -p --output-format json --json-schema …`, `CLAUDECODE` removed from env), behind one function `callModel()` in `server/model/provider.ts` |
| Persistence | Version history in browser `localStorage`; embedding cache on disk (`server/data/cache/`) |

### The image model problem

No image-generation model is available (no torch/diffusers, no API key). `model_2` (text→image
with cross-attention) and `model_3` (inpainting) are therefore realised with Claude via the CLI:

* **model_2 generate** returns an SVG image (512×512) **plus** a raw cross-attention record: for
  every prompt token, a list of weighted elliptical regions saying where in the image that token
  was drawn. This is `cross_attention_1`.
* **model_2 translate** (text-encoder role) returns a fixed-dimension style embedding for
  modifiers (Claude scores each modifier on 16 named style axes).
* **model_3 modify** (inpainting) receives the current SVG, the mask, and the inpainting prompt
  and returns a replacement SVG; a deterministic composite step keeps everything outside the
  mask unchanged so the mask constraint is enforced in code, not only in the prompt.

## Representations

| id | type (TS) | contents | file |
| --- | --- | --- | --- |
| initial_prompt | `string` | user's rough prompt | `client/src/state.ts` |
| prompt | `string` (versioned via version records) | refined/edited text-to-image prompt | `client/src/state.ts` |
| image / regenerated_image / attention_adjusted_image / image_2 | `string` (SVG markup) | generated image | `shared/types.ts` `Generation.svg` |
| cross_attention / regenerated_… / adjusted_… | `CrossAttention` = `{tokenIndex, regions[{cx,cy,rx,ry,w}]}[]` | raw per-token attention from model_2 | `shared/types.ts` |
| attention_maps (*) | `number[][]` per token (16×16 grid, normalised) | rasterised attention per token | `shared/types.ts` |
| token_saliency | `number[]` | one value per token, sums to 1 | `shared/types.ts` |
| saliency_view | React view | prompt tokens shaded by saliency | `client/src/components/SaliencyView.tsx` |
| version_records (*) | `VersionRecord[]` | every generated/edited image with prompt, attention, saliency, kind, parent | `shared/types.ts`, `client/src/state.ts` |
| diffusion_db_entries (*) | `DbEntry[]` `{id, prompt, seed, palette}` | bundled sample of prompt-gallery entries | `server/data/diffusiondb.json` |
| modifier_frequencies | `{modifier, count}[]` table | counts of comma-separated modifiers | `server/tools/modifiers.ts` |
| popular_modifiers (*) | `string[]` | top-N modifiers | `server/tools/modifiers.ts` |
| selected_modifier | `string` | modifier of the prompt the user clicked | `client/src/components/ModifierPanel.tsx` |
| selected_modifier_embedding, modifier_embeddings (*) | `number[]` | 16-d style vectors | `server/model/embed.ts` |
| similar_modifiers / dissimilar_modifiers (*) | `{modifier, score}[]` | cosine top/bottom-k | `server/tools/match.ts` |
| replacement_modifier | `string` | modifier chosen to replace | ModifierPanel |
| style_query_modifiers (*) | `string[]` | modifiers the user types/picks | `client/src/components/StyleExplorer.tsx` |
| example_images / example_prompts (*) | `DbEntry[]` thumbnails + prompts | matched entries | StyleExplorer |
| hovered_example | `DbEntry` | example under the pointer | StyleExplorer |
| inspected_example_prompt | `string` split into modifiers | prompt of hovered example | StyleExplorer |
| chosen_style_modifiers (*) | `string[]` | modifiers ticked to add | StyleExplorer |
| hovered_token | `number` (token index) | token under pointer in saliency view | SaliencyView |
| selected_attention_map | `number[][]` | map of hovered token | `client/src/tools/attention.ts` |
| related_tokens (*) | `number[]` | tokens whose maps correlate most | `shared/attention.ts` (tool_4) |
| token_explanation_view | React view | heat-map overlay + related tokens | `client/src/components/TokenExplanation.tsx` |
| selected_attention_tokens (*) | `number[]` | tokens to re-weight | `client/src/components/AttentionTuner.tsx` |
| attention_factors | `Record<tokenIndex, number>` 0–3 | weights per selected token | AttentionTuner |
| inpainting_mask | `boolean[32][32]` | brush-painted region | `client/src/components/InpaintCanvas.tsx` |
| inpainting_prompt | `string` | what to put in the mask | InpaintCanvas |
| selected_versions (*) | `string[]` version ids | versions ticked for comparison | `client/src/components/VersionHistory.tsx` |
| comparison_images / prompts / explanations (*) | extracted from records | | `client/src/components/VersionComparison.tsx` |
| version_comparison_view | React view | side-by-side columns | VersionComparison |

## Transformations (process order)

| # | actor op | implementation | file |
| --- | --- | --- | --- |
| P1 | model_1 modify ~ | `refinePrompt()` → `POST /api/refine` | `server/model/refine.ts` |
| P1 | model_2 generate ~ | `generateImage()` → `POST /api/generate` | `server/model/generate.ts` |
| P1 | tool_3 extract | `extractAttention()` (rasterise regions → maps + saliency) | `shared/attention.ts` |
| P1 | tool_1 translate | `<SaliencyView>` | client |
| P1 | tool_1 compose | `composeVersionRecord()` | `client/src/state.ts` |
| P2 | tool_2 extract | `extractModifierFrequencies()` | `server/tools/modifiers.ts` |
| P2 | tool_1 select | `selectPopularModifiers()` → `GET /api/modifiers` | same |
| P3 | human select | click modifier chip in prompt | ModifierPanel |
| P3 | model_2 translate | `embedModifiers()` → `POST /api/modifiers/similar` | `server/model/embed.ts` |
| P3 | tool_1 match | `matchModifiers()` cosine | `server/tools/match.ts` |
| P3 | human select | click a similar / dissimilar modifier | ModifierPanel |
| P3 | tool_1 modify | `replaceModifier()` | `shared/prompt.ts` |
| P4 | human specify | modifier query input | StyleExplorer |
| P4 | tool_1 match | `matchEntries()` → `POST /api/examples` | `server/tools/match.ts` |
| P4 | human select | hover thumbnail | StyleExplorer |
| P4 | tool_1 extract | `splitModifiers()` of hovered prompt | `shared/prompt.ts` |
| P4 | human select | tick modifiers | StyleExplorer |
| P4 | tool_1 modify | `appendModifiers()` | `shared/prompt.ts` |
| P5 | human modify | edit prompt text | `PromptEditor.tsx` |
| P5 | model_2 generate ~, tool_3 extract, tool_1 translate | same functions as P1 | |
| P5 | tool_1 expand | `addVersion()` and make it current | `state.ts` |
| P6 | human select | hover token in saliency view | SaliencyView |
| P6 | tool_1 extract | `attentionMapFor()` | `shared/attention.ts` |
| P6 | tool_4 match | `relatedTokens()` (cosine of maps) | `shared/attention.ts` |
| P6 | tool_1 translate | `<TokenExplanation>` heat-map overlay | client |
| P7 | human select, human specify | tick tokens, sliders | AttentionTuner |
| P7 | model_2 generate ~ | `generateImage({factors})` | `server/model/generate.ts` |
| P7 | tool_3 extract, tool_1 translate, tool_1 expand | as above | |
| P8 | human select | paint mask with brush | InpaintCanvas |
| P8 | human specify | inpainting prompt | InpaintCanvas |
| P8 | model_3 modify ~ | `inpaint()` → `POST /api/inpaint` + `compositeInpaint()` | `server/model/inpaint.ts` |
| P8 | tool_1 expand | `addVersion()` | state.ts |
| P9 | human select | tick versions | VersionHistory |
| P9 | tool_1 extract, tool_1 compose | `<VersionComparison>` | client |

## Images
The design lists no images.

## Open choices and defaults taken
* Layout: three columns — left: prompt workflow (initial prompt → refined prompt editor, modifier
  panel, style explorer); centre: current image with token-explanation overlay, saliency view,
  attention tuner, inpainting; right: version history and comparison.
* Loading states for every `~` step; refined prompt is shown in an editable field before
  generating (human reviews model_1 output). Regenerate button on every generative step.
* Process 1 trigger: "Refine & generate" button; the user can also skip refinement? No — the
  design always refines, so the only path from the initial prompt goes through model_1.
* DiffusionDB: no network fetch; a bundled synthetic sample of 400 gallery prompts (scripts/build-db.ts) with
  procedurally rendered thumbnails (deterministic SVG from palette + seed).
