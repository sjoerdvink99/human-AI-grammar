# PLAN — System X (data analogies → illustration)

Design: `design.json` (3 processes, no references, no images).
Repository was empty → proposed minimal stack (taken as default, no confirmation round):

- **Backend**: Node 20, built-in `node:http` only (no dependencies). ES modules.
- **Frontend**: one static page, vanilla JS ES modules, plain CSS. No build step.
- **Model provider**: one function `callModel({ system, prompt, schema })` in `server/llm.js` that shells out to
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env. Swap provider there.
- **model_2 (text-to-image)**: no image API is available, so `generateImage(prompt)` in `server/llm.js` asks the same CLI
  for a standalone SVG; the SVG is sanitised and validated by a tool function. Swap this one function for a real T2I model.
- **Deterministic tools**: `public/lib/tools.js`, an ES module shared by server and browser (scoring/ranking also runs live in the browser for process 2).
- **Persistence**: none beyond the browser session (state lives in memory; earlier versions kept in the state object).
- **Tests**: `node --test` on the tool module and on the LLM wrapper's parsing.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| data_sentence | `string` | user sentence with a number | `public/app.js` (state.data_sentence) |
| analogy_settings | `{input_format: 'sentence'\|'structured', strategy: 'repetition'\|'comparison'\|'fraction', value?, unit?, subject?}` | input format + analogy strategy | `public/app.js`, validated in `tools.js#validateSettings` |
| few_shot_examples | `string[]` per strategy | example analogies | `data/few_shot_examples.json` |
| analogy_prompt | `string` (+ parsed quantity) | assembled prompt | `tools.js#composeAnalogyPrompt` |
| analogy_objects_1/2/3 | `{id,name,value,unit,description,familiarity,concreteness}[]` | objects; v2 values corrected, v3 descriptions corrected | `server/pipeline.js` |
| calculated_analogies | `{id, ratio, display, relation, …object}[]` | computed ratios | `tools.js#executeCalculations` |
| analogy_sentences_1/2 | `{id,text}[]` | templated / polished sentences | `tools.js#composeSentences`, `pipeline.js#polishSentences` |
| ranking_scores_1/2 | `{id, similarity, familiarity, concreteness, total}[]` (0..1) | scores | `tools.js#evaluateAnalogies` |
| ranked_analogies_1/2 | `{id,text,scores,object}[]` ordered | ranked list | `tools.js#rankAnalogies` |
| ranking_weights | `{similarity, familiarity, concreteness}` 0..1 | sliders | `public/app.js` |
| chosen_analogy_1/2 | `string` | picked then edited sentence | `public/app.js` |
| theme | `string` | interpreted theme | `pipeline.js#recommendDesign` |
| design_keywords_1/2 | `{visual_attributes[], objects[], backgrounds[]}` | keyword suggestions, user-edited | `pipeline.js`, `app.js` chip editor |
| selected_keywords | `{category, text}[]` | checked keywords | `app.js` |
| image_prompts | `{id, kind:'object'\|'background', keyword, prompt}[]` | T2I prompts | `tools.js#composeImagePrompts` |
| illustration_materials | `{id, kind, keyword, svg}[]` | generated pieces | `server/llm.js#generateImage` + `tools.js#sanitizeSvg` |
| illustration | layered SVG scene (export SVG/PNG) | final assembly | `public/composer.js` |

## Transformations

| # | actor op | implementation | file |
| --- | --- | --- | --- |
| P1.1 | tool compose | `composeAnalogyPrompt` (parses quantity, adds few-shots) | tools.js |
| P1.2 | model_1 generate~ | `generateObjects` | pipeline.js |
| P1.3 | model_1 modify~ | `correctValues` (fact-check + convert to data unit) | pipeline.js |
| P1.4 | model_1 modify~ | `correctDescriptions` | pipeline.js |
| P1.5 | tool execute | `executeCalculations` | tools.js |
| P1.6 | tool compose | `composeSentences` (templates per strategy) | tools.js |
| P1.7 | model_1 modify~ | `polishSentences` (validated: number must survive, else template kept) | pipeline.js |
| P1.8 | tool evaluate | `evaluateAnalogies` (default weights) | tools.js |
| P1.9 | tool rank | `rankAnalogies` | tools.js |
| P2.1 | human specify | weight sliders | app.js |
| P2.2 | tool evaluate | `evaluateAnalogies(weights)` live | tools.js (browser) |
| P2.3 | tool rank | `rankAnalogies` | tools.js (browser) |
| P2.4 | human select | radio on ranked list | app.js |
| P2.5 | human modify | textarea edit of chosen analogy | app.js |
| P3.1 | model_1 generate~ | `recommendDesign` → theme + keywords | pipeline.js |
| P3.2 | human modify | chip editor (edit / remove / add) | app.js |
| P3.3 | human select | checkboxes on chips | app.js |
| P3.4 | tool compose | `composeImagePrompts` | tools.js |
| P3.5 | model_2 generate~ | `generateImage` per prompt (parallel, regenerate per item) | llm.js |
| P3.6 | human compose | in-app layer composer + download of materials for external software | composer.js |

## Open choices (defaults taken)

- Layout: three-step single page (1 Generate · 2 Rank & refine · 3 Illustrate) with a collapsible pipeline trace per process.
- Process 1 streams per-step progress as NDJSON so the generative steps have visible loading states.
- Similarity = magnitude closeness of the ratio to a strategy-specific target; familiarity/concreteness = model-rated 1–5 attributes of each object (corrected in the modify steps), normalised by the tool.
- Design says the user assembles "using external design software": materials are downloadable (SVG/PNG) for that, and a minimal in-app composer is also provided so the flow is complete in the app.
