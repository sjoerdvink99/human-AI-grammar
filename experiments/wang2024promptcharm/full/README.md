# System X — iterative text-to-image creation

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in [`design.json`](design.json): prompt optimization, modifier
mining, modifier replacement, style exploration, prompt editing and regeneration, token attention explanations,
attention adjustment, masked inpainting, and version comparison. See [PLAN.md](PLAN.md) for the plan and
[NOTES.md](NOTES.md) for every decision the design left open.

## Run

Requires Node 20+ and a logged-in [Claude Code](https://claude.com/claude-code) CLI on `PATH` (no API key is used).

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm start          # build, then serve UI + API on http://localhost:8787
npm test           # vitest
npm run typecheck
```

Environment: `CLAUDE_MODEL` (optional model alias for the CLI), `CLAUDE_BIN`, `MODEL_CONCURRENCY` (default 3), `PORT`.

All model steps go through `callModel()` in [`server/model.ts`](server/model.ts), which runs
`claude -p --output-format json --tools "" --system-prompt …` with `CLAUDECODE` removed from the environment.
Swap the provider there.

**Important substitution.** No image model is available, so model_2 (diffusion) and model_3 (inpainting) are
played by the language model drawing 512×512 **SVG** images. model_2 must annotate each drawn element with
`data-attn="token:weight …"`; that is the cross-attention from which tool_3 derives real per-token spatial maps.
DiffusionDB is replaced by a seeded synthetic corpus (`npm run build-db`); see NOTES.md.

## Transformation → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model_1 modify]~` initial_prompt → prompt | `model1OptimizePrompt` in `server/models.ts`, `POST /api/optimize`, "Optimize prompt" in `src/components/PromptPanel.tsx` |
| 1 | `[model_2 generate]~` prompt → image + cross_attention | `model2Generate` in `server/models.ts`, `POST /api/generate`, `runGenerationPipeline` in `src/lib/pipeline.ts` |
| 1 | `[tool_3 extract]` → attention_maps + token_saliency | `tool3Extract` in `src/lib/tool3.ts` |
| 1 | `[tool_1 translate]` → saliency_view | `src/components/SaliencyView.tsx` |
| 1 | `[tool_1 compose]` → version_records | `recordVersion` in `server/store.ts`, `POST /api/versions` |
| 2 | `[tool_2 extract]` diffusion_db_entries → modifier_frequencies | `tool2MineNgrams` in `server/tool2.ts` (server start) |
| 2 | `[tool_1 select]` → popular_modifiers | `selectPopularModifiers` in `server/tool2.ts`, `GET /api/modifiers` |
| 3 | `[human select]` selected_modifier | phrase chips in `PromptPanel.tsx` → "⇄ Replace" |
| 3 | `[model_2 translate]` → modifier embeddings | `model2EmbedBatch` in `server/models.ts` (cached in `server/store.ts`), `POST /api/replace-suggestions` |
| 3 | `[tool_1 match]` → similar / dissimilar modifiers | `matchSimilarDissimilar` in `server/tool1.ts`; shown in `src/components/ReplacePanel.tsx` |
| 3 | `[human select]` + `[tool_1 modify]` replacement → prompt | `onChooseReplacement` in `src/App.tsx`, `replacePhrase` in `shared/prompt.ts` |
| 4 | `[human specify]` style_query_modifiers | `src/components/StyleExplorer.tsx` (prompt chip "Explore style", popular list, free text) |
| 4 | `[tool_1 match]` → example_images + example_prompts | `matchExamples` in `server/tool1.ts`, `POST /api/examples`, `GET /api/examples/:id/image` |
| 4 | `[human select]` hovered_example → `[tool_1 extract]` inspected_example_prompt | hover in the gallery, `StyleExplorer.tsx` |
| 4 | `[human select]` chosen_style_modifiers → `[tool_1 modify]` | checkboxes + "Append to prompt", `appendPhrases` in `shared/prompt.ts` |
| 5 | `[human modify]` prompt_1 → prompt_2 | working-prompt textarea and chip × in `PromptPanel.tsx` (`removePhrase`) |
| 5 | `[model_2 generate]~` → `[tool_3 extract]` → `[tool_1 translate]` → `[tool_1 expand]` | "Regenerate image" → `runGenerationPipeline` (kind `regenerate`) |
| 6 | `[human select]` hovered_token | hover in `SaliencyView.tsx` |
| 6 | `[tool_1 extract]` selected_attention_map | `selectAttentionMap` in `src/lib/tool3.ts` |
| 6 | `[tool_4 match]` related_tokens | `tool4RelatedTokens` in `src/lib/tool4.ts` |
| 6 | `[tool_1 translate]` token_explanation_view | heat overlay in `src/components/ImageStage.tsx` + highlighted tokens |
| 7 | `[human select]` selected_attention_tokens, `[human specify]` attention_factors | click tokens + sliders, `src/components/AttentionPanel.tsx` |
| 7 | `[model_2 generate]~` with scaled cross-attention | `model2Generate(prompt, factors)` + `scaleCrossAttention` hook in `shared/crossAttention.ts` |
| 7 | `[tool_3 extract]` → `[tool_1 translate]` → `[tool_1 expand]` | `runGenerationPipeline` (kind `attention`) |
| 8 | `[human select]` inpainting_mask, `[human specify]` inpainting_prompt | brush on `ImageStage.tsx`, `src/components/InpaintPanel.tsx` |
| 8 | `[model_3 modify]~` → image_2 | `model3Inpaint` in `server/models.ts` (clipped by `compositeInpaint` in `server/svg.ts`), `POST /api/inpaint` |
| 8 | `[tool_1 expand]` | `onInpaint` in `src/App.tsx` → `POST /api/versions` (kind `inpaint`) |
| 9 | `[human select]` selected_versions | checkboxes in `src/components/VersionHistory.tsx` (last two preselected) |
| 9 | `[tool_1 extract]` + `[tool_1 compose]` → version_comparison_view | `src/components/CompareView.tsx` |
