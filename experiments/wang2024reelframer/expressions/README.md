# System X — news article → narrative video storyboard

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Paste a news article, pick a framing, edit the
premise, review a script that is highlighted against the premise, define and draw the visual
look, then get a shot-by-shot storyboard you can export.

## Run

```bash
npm install
npm run build && npm start      # http://localhost:8787
# or, for development (Vite on :5173 proxying the API on :8787)
npm run dev
```

Requires the Claude Code CLI (`claude`) on `PATH` and logged in. Every model step goes through
`callModel()` in `server/llm.ts`, which runs `claude -p --output-format json` with `CLAUDECODE`
removed from the environment. Set `MODEL_1`, `MODEL_2` or `MODEL_3` to override the model used for each role
(defaults: sonnet / haiku / sonnet). `CLAUDE_BIN` overrides the CLI path.

```bash
npm run typecheck && npm test
```

## Design → code

| Process · step | Grammar | Code |
| --- | --- | --- |
| P1.1 | `[model_1 extract]~` article → news_information | `extractNewsInformation` (`server/steps.ts`), UI `src/process1/ArticleStep.tsx` |
| P1.2 | `[human select]` → framing | framing buttons in `ArticleStep.tsx`; set `FRAMINGS` in `shared/types.ts` |
| P1.3 | `[model_1 generate]~` article + framing → premise_1 | `generatePremise` (`server/steps.ts`) |
| P1.4 | `[human modify]` premise_1 → premise_2 | form editor in `src/process1/PremiseStep.tsx` |
| P1.5 | `[tool compose]` → script_prompt | `composeScriptPrompt` (`shared/tools.ts`) |
| P1.6 | `[model_1 generate]~` → script_1 | `generateScript` (`server/steps.ts`) |
| P1.7 / P1.10 | `[model_2 match]` → matched_spans_1/2 | `matchSpans` (`server/steps.ts`) + `locateSpans` validation (`shared/tools.ts`) |
| P1.8 / P1.11 | `[tool translate]` → highlighted_script_1/2 | `translateHighlight` (`shared/tools.ts`), `src/components/HighlightedScript.tsx` |
| P1.9 | `[human modify]` script_1 → script_2 | editor in `src/process1/ScriptStep.tsx` |
| P2.1 | `[model_1 generate]~` premise_2 + script_2 → visual_details_1 | `generateVisualDetails` (`server/steps.ts`), UI `src/process2/VisualsStep.tsx` |
| P2.2 / P2.5 | `[tool compose]` → image_prompts_1/2 | `composeImagePrompts` (`shared/tools.ts`) |
| P2.3 / P2.6 | `[model_3 generate]~` → character/background images 1/2 | `generateImage` (`server/steps.ts`), client queue `generateImages` (`src/api.ts`) |
| P2.4 | `[human modify]` visual_details_1 → visual_details_2 | editor in `VisualsStep.tsx` |
| P3.1 | `[model_1 generate]~` → shot_descriptions | `generateShots` (`server/steps.ts`), UI `src/process3/StoryboardStep.tsx` |
| P3.2 | `[tool compose]` → shot_image_prompts | `composeShotImagePrompts` (`shared/tools.ts`) |
| P3.3 | `[model_3 generate]~` → shot_images | `generateImage` |
| P3.4 | `[tool compose]` → storyboard | `composeStoryboard`, `storyboardToHtml` (`shared/tools.ts`) |

State lives in `src/state.ts` (`Project`), with one field per design identifier and version
(`premise_1`, `premise_2`, `script_1`, `script_2`, …). It is saved to localStorage.
