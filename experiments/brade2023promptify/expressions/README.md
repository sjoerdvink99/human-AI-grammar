# System X — prompt & image workbench

An implementation of the Human-AI grammar design in [`design.json`](design.json) (17 processes). A user grows a short
subject into a detailed subject description, adds a style grounded in community prompts, generates images, explores them
on a similarity canvas with clusters, and folds keywords mined from single images or whole clusters back into the prompt.

![Canvas with clusters and inspector](docs/inspector.png)

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. All model steps call it.

```bash
npm install
npm run dev        # API on :8787 + Vite on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
npm test           # unit tests for the deterministic tools
```

On first start the server embeds the bundled community prompts (P4) with the model. That takes about 30 s, and the
result is cached in `data/cache/`. Model aliases per role can be overridden with `MODEL_1` … `MODEL_5`
(defaults: sonnet for prompt writing and image drawing, haiku for embedding, matching and captioning).

## Model provider

Every model step goes through one function, `callModel()` in [`server/llm.ts`](server/llm.ts). It runs
`claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment and returns
the validated structured output. To use another provider, replace that function.

No image or embedding API is available, so:
- **model_3** (image generator) draws each image as a self-contained **SVG**, which is sanitised and validated in `server/svg.ts`.
- **model_2 / model_4 translate** (embeddings) score each text or image on 32 interpretable visual axes (`shared/axes.ts`), a shared CLIP-like space.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| P1 | `[tool_1 compose]` atomic_subject → subject_query | `composeSubjectQuery` — server/tools.ts |
| P1 | `[model_1 expand]~` → subject_suggestions* | `model1ExpandSubject` — server/models.ts |
| P1 | `[tool_1 compose]` → subject_history | `addSubjectRound` — src/store.ts |
| P1 | `[tool_1 select]` → subject_prompt (default) | `addSubjectRound` picks the first suggestion — src/store.ts |
| P2 | `[human specify]` steering_instruction | steering field — src/components/SubjectPanel.tsx |
| P2 | `[tool_1 compose]` → steered_subject_query | `composeSteeredSubjectQuery` — server/tools.ts |
| P2 | `[model_1 modify]~` → subject_suggestions_2* | `model1SteerSubject` — server/models.ts |
| P2 | `[tool_1 compose]`, `[tool_1 select]` (loop) | `addSubjectRound`; earlier rounds kept as tabs — SubjectPanel.tsx |
| P3 | `[human select]` subject_prompt_2 | suggestion buttons — SubjectPanel.tsx |
| P4 | `[tool_1 select]` diffusiondb → community_prompts* | `parseCsv`, `selectCommunityPrompts` — server/community.ts |
| P4 | `[model_2 translate]` → community_embeddings* | `model2Embed` (batched, disk-cached) — server/models.ts, server/community.ts |
| P5 | `[human specify]` atomic_style | style field — src/components/StylePanel.tsx |
| P5 | `[model_2 translate]` → style_embedding | `retrieveExamples` → `model2Embed` — server/community.ts |
| P5 | `[tool_2 match]` → retrieved_examples* | `topKCosine` — shared/geometry.ts |
| P5 | `[tool_1 compose]` → style_queries* | `composeStyleQueries` — server/tools.ts |
| P5 | `[model_1 expand]~` → styled_prompts* | `model1ExpandStyle` — server/models.ts |
| P5 | `[tool_1 select]` → image_prompt (default) | first styled prompt — StylePanel.tsx |
| P6 | `[human select]` image_prompt_2 | styled-prompt buttons — StylePanel.tsx |
| P7 | `[human modify]` image_prompt_3 | prompt textarea + version list — src/components/PromptPanel.tsx |
| P8 | `[human specify]` negative_prompt + generation_settings | form — PromptPanel.tsx |
| P8 | `[model_3 generate]~` → images* | `model3GenerateImages` + `sanitizeSvg` — server/models.ts, server/svg.ts |
| P8 | `[human select]` selected_image | click on canvas — src/components/ImageCanvas.tsx |
| P8 | `[model_5 generate]~` → image_caption | `model5Caption` via `captionAndMatch` — server/models.ts, src/analysis.ts |
| P8 | `[model_4 match]` → matched_keywords* | `model4MatchKeywords` (restricted to corpus) — server/models.ts |
| P8 | `[tool_1 compose]` → image_modifiers* | `composeImageModifiers` — shared/modifiers.ts |
| P8 | `[human select]` selected_modifier | keyword chips — src/components/Inspector.tsx |
| P8 | `[tool_1 compose]` → integration_query | `composeIntegrationQuery` — server/tools.ts |
| P8 | `[model_1 modify]~` → image_prompt (loop to generate) | `model1Integrate` — server/models.ts |
| P9 | `[model_4 translate]` → image_embeddings* | `model4EmbedImages` via `analyseMissing` — server/models.ts, src/analysis.ts |
| P9 | `[tool_3 translate]` → projected_coordinates | `pca2d` — shared/geometry.ts |
| P9 | `[tool_1 modify]` → image_layout | `layoutFromProjection` — shared/geometry.ts |
| P9 | `[tool_1 compose]` → image_canvas | ImageCanvas.tsx |
| P10 | `[tool_4 assign]` → cluster_memberships* | `kmeansAuto` — shared/geometry.ts |
| P10 | `[tool_1 compose]` → image_canvas_2 + minimap | cluster hulls — ImageCanvas.tsx; src/components/Minimap.tsx |
| P11 | `[human modify]` image_layout_2 | drag thumbnails → `layoutOverrides` — ImageCanvas.tsx |
| P11 | `[tool_1 compose]` → image_canvas_3 | ImageCanvas.tsx |
| P12 | `[human specify]` scale | Spread slider — ImageCanvas.tsx |
| P12 | `[tool_1 modify]` → image_layout_3, compose | `scaleLayout` — shared/geometry.ts |
| P13 | `[model_5 generate]~` → image_captions* | `model5Caption` (auto after each generation) — src/analysis.ts |
| P13 | `[model_4 match]` → image_keywords* | `model4MatchKeywords` — src/analysis.ts |
| P13 | `[tool_1 compose]` → image_modifier_sets* | `composeImageModifierSets` — shared/modifiers.ts |
| P13 | `[tool_1 extract]` → cluster / unique_cluster_modifier_sets* | `extractClusterModifierSets` — shared/modifiers.ts |
| P14 | `[human select]` inspected_image | click on canvas — ImageCanvas.tsx |
| P14 | `[tool_1 extract]` → cluster_modifiers*, unique_cluster_modifiers* | `extractForCluster` — shared/modifiers.ts |
| P14 | `[human select]` selected_cluster_modifier | cluster chips — Inspector.tsx |
| P14 | `[tool_1 compose]` → cluster_integration_query | `composeClusterIntegrationQuery` — server/tools.ts |
| P14 | `[model_1 modify]~` → image_prompt_4 | `model1Integrate` — server/models.ts |
| P15 | `[human modify]` negative_prompt_2 | negative prompt textarea — PromptPanel.tsx |
| P16 | `[human select]` visible_prompts* | checkboxes — src/components/HistoryPanel.tsx |
| P16 | `[tool_1 select]` → visible_images*, compose | filter in ImageCanvas.tsx |
| P17 | `[human select]` unwanted_images* | Shift/⌘-click on canvas — ImageCanvas.tsx |
| P17 | `[tool_1 modify]` → images_2*, compose | `removeUnwanted` — src/store.ts |

Bundled data: `data/diffusiondb_sample.csv` (97 community-style prompts written for this app in a DiffusionDB-like
schema; no data was downloaded), `data/modifier_corpus.json` (171 style keywords), `data/integration_examples.json`
(6 few-shot examples).
