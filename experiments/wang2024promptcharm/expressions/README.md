# System X — prompt studio

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json`: write a rough idea, have it refined
into a text-to-image prompt, generate an image, see which words of the prompt the image attends to,
swap or add style modifiers, re-weight words, inpaint regions, and compare versions.

## Run

```bash
npm install
npm run build      # type-check + build the client
npm start          # http://localhost:3001
# or, for development with hot reload:
npm run dev        # client on http://localhost:5173, API on :3001
npm test           # unit tests for the deterministic tool steps
```

Requires the Claude Code CLI (`claude`) on `PATH` and logged in. Every model step calls
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment, via
`callModel()` in `server/model/provider.ts` — replace that one function to switch provider.
Optional env: `CLAUDE_MODEL`, or per role `MODEL_1`, `MODEL_2`, `MODEL_3` (e.g. `MODEL_2=sonnet` for faster images).

**Images are SVG.** No image model is available, so the "image model" (model_2) is Claude drawing an SVG
and reporting per-token cross-attention regions; inpainting (model_3) is Claude redrawing the SVG, composited
inside the mask by code. Generation takes ~30 s.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model_1 modify]~` initial_prompt → prompt | `server/model/refine.ts` `refinePrompt()`; triggered by *Refine & generate* in `client/src/components/PromptPanel.tsx` |
| 1 | `[model_2 generate]~` prompt → image + cross_attention | `server/model/generate.ts` `generateImage()` (`POST /api/generate`) |
| 1,5,7 | `[tool_3 extract]` → attention_maps + token_saliency | `shared/attention.ts` `extractAttention()` (called in `composeVersionRecord()`) |
| 1,5,7 | `[tool_1 translate]` → saliency_view | `client/src/components/SaliencyView.tsx` |
| 1 | `[tool_1 compose]` → version_records | `client/src/state.ts` `composeVersionRecord()` + `addVersion()` |
| 2 | `[tool_2 extract]` → modifier_frequencies | `server/tools/modifiers.ts` `extractModifierFrequencies()` (at server start; table in ModifierPanel) |
| 2 | `[tool_1 select]` → popular_modifiers | `server/tools/modifiers.ts` `selectPopularModifiers()` (`GET /api/modifiers`) |
| 3 | `[human select]` selected_modifier | modifier chips under the prompt, `PromptPanel.tsx` |
| 3 | `[model_2 translate]` → embeddings | `server/model/embed.ts` `embedModifiers()` (`POST /api/modifiers/similar`) |
| 3 | `[tool_1 match]` → similar / dissimilar | `server/tools/match.ts` `matchModifiers()` |
| 3 | `[human select]` replacement_modifier, `[tool_1 modify]` | `ModifierPanel.tsx` → `shared/prompt.ts` `replaceModifier()` |
| 4 | `[human specify]` style_query_modifiers | query chips + input, `StyleExplorer.tsx` |
| 4 | `[tool_1 match]` → example images + prompts | `server/tools/match.ts` `matchEntries()` (`POST /api/examples`), thumbnails `shared/thumbnail.ts` |
| 4 | `[human select]` hovered_example, `[tool_1 extract]` inspected prompt | hover / pin in `StyleExplorer.tsx`, `splitModifiers()` |
| 4 | `[human select]` chosen_style_modifiers, `[tool_1 modify]` | checkboxes → `appendModifiers()` |
| 5 | `[human modify]` prompt → `[model_2 generate]~` … `[tool_1 expand]` | prompt textarea + *Regenerate*, `PromptPanel.tsx`; `addVersion()` |
| 6 | `[human select]` hovered_token | hover a word in `SaliencyView` (in `ImageStage.tsx`) |
| 6 | `[tool_1 extract]` selected_attention_map | `shared/attention.ts` `attentionMapFor()` |
| 6 | `[tool_4 match]` related_tokens | `shared/attention.ts` `relatedTokens()` |
| 6 | `[tool_1 translate]` token_explanation_view | heat-map canvas over the image (`client/src/heatmap.ts`) + caption, `ImageStage.tsx` |
| 7 | `[human select]` tokens, `[human specify]` attention_factors | click words + sliders, `ImageStage.tsx` |
| 7 | `[model_2 generate]~` with factors … `[tool_1 expand]` | `generateImage(prompt, factors)`; `addVersion()` |
| 8 | `[human select]` inpainting_mask, `[human specify]` inpainting_prompt | *Inpaint* tab brush + input, `ImageStage.tsx` |
| 8 | `[model_3 modify]~` → image_2 | `server/model/inpaint.ts` `inpaint()` + `server/tools/svg.ts` `compositeInpaint()` |
| 8 | `[tool_1 expand]` | `addVersion()` |
| 9 | `[human select]` selected_versions | checkboxes in `VersionHistory.tsx` |
| 9 | `[tool_1 extract]`, `[tool_1 compose]` → version_comparison_view | `VersionComparison.tsx` |
