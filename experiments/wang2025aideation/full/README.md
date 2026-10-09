# Concept Ideation (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A web app for environment concept designers: brainstorm diverse visual ideas, inspect their keywords,
search reference images by keyword, refine by combining a reference or by instruction, and explore related scenes.
Built from `design.json` (Human-AI grammar design).

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) logged in, internet access for the image search.

```bash
npm install
npm run dev          # server on :8787, client on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
```

Checks: `npm run typecheck`, `npm test`, and an end-to-end walk with `node tests/e2e-walk.mjs` (needs `npm run dev` running).

Environment variables: `MODEL_TEXT`, `MODEL_IMAGE`, `MODEL_VISION` (Claude model aliases, default `sonnet`),
`MODEL_CONCURRENCY` (default 6), `CLAUDE_BIN`, `PORT`, `DATA_DIR`.

## Model provider

Every model step goes through `callModel()` in `server/llm.ts`, which runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment (structured output via `--json-schema`;
vision via the `Read` tool restricted to the image directory). Replace that one function to swap providers.
The image-generation model (model_4) is realised as an LLM that paints an SVG (`generateImage()` in `server/models.ts`);
replace that function's body to use a text-to-image API.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Brainstorm from text | `[model_2 generate]~` design_instruction + creative_scores → idea_descriptions | `brainstormDescriptions()` `server/models.ts`, `POST /api/brainstorm`, `InputPanel.brainstorm()` |
| 1, 2, 5, 6, 7 | `[model_3 extract]` descriptions → keywords (6 facets) | `extractKeywords()` `server/models.ts`, `POST /api/keywords` |
| 1, 2, 5, 6, 7 | `[model_4 generate]~` description → image | `generateImage()` `server/models.ts`, `POST /api/image`, `paintIdea()` `client/src/pipeline.ts` |
| 2 Brainstorm with image | `[model_1 translate]~` input_image → image_caption | `captionImage()` `server/models.ts`, `POST /api/upload` + `POST /api/caption` |
| 2 | `[model_2 generate]~` instruction + caption + scores → image_idea_descriptions | `brainstormDescriptions({imageCaption})` |
| 3 Inspect an idea | `[human select]` idea from overview | `IdeaCard` click → `selectIdea` (`IdeasOverview.tsx`) → `DetailPanel.tsx` |
| 4 Research references | `[human select]` keyword chip → search_keyword | `searchKeywordClick()` `DetailPanel.tsx` |
| 4 | `[tool execute]` keyword → 50 reference_images, more on scroll | `searchImages()` `server/search.ts` (Wikimedia Commons, Openverse fallback), `GET /api/search`, `ReferencesTab` |
| 5 Combine reference | `[human select]` reference_image | `ReferencesTab` (pick → combine bar) |
| 5 | `[model_1 translate]~` reference_image → reference_caption | `captionImage()` via `POST /api/caption {url}` |
| 5 | `[model_5 modify]~` description + keyword + caption + scores → 5 combined_descriptions | `combineDescriptions()`, `POST /api/combine` |
| 5, 6 loop | `[human select]` a variation → becomes the opened idea | card click in the round (`IdeasOverview.tsx`) |
| 6 Refine by instruction | `[human specify]` refinement_instruction | `RefineTab` `DetailPanel.tsx` |
| 6 | `[model_6 modify]~` description + instruction + scores → 5 descriptions | `refineDescriptions()`, `POST /api/refine` |
| 7 Related scene | `[human specify]` next_scene_instruction | `NextSceneTab` `DetailPanel.tsx` |
| 7 | `[model_2 generate]~` description + instruction + scores → next_idea_descriptions | `brainstormDescriptions({baseDescription})` |

The client chains each process step by step in `runPipeline()` (`client/src/pipeline.ts`), so captions, descriptions,
keywords and images appear progressively. Every run is kept as a *round* in the overview so earlier results stay comparable.
