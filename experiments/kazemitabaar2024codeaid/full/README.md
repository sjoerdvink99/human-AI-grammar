# System X — C programming assistant

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar). Students ask C questions, ask about their own code, get help writing code, have code explained, and get help fixing it. The app never shows the code the model generates. Students see prose answers, pseudocode they can hover over, line-by-line explanations, and hints placed on their own code. The redesigned version (V2) and the initial version (V1) are both available through a switch in the header.

## Run

```bash
npm start            # http://localhost:5173 ; model calls go through the local `claude` CLI
npm run dev:mock     # same UI with a deterministic mock model (no CLI calls)
npm test             # unit tests + HTTP tests of every process (mock model)
npm run check        # syntax check of all sources
```

Requirements: Node ≥ 20, and the `claude` CLI on PATH and logged in. There are no npm dependencies.
Environment variables: `PORT`, `MODEL_1` (default `haiku`, the V1 model), `MODEL_2` (default `sonnet`, the V2 model), `MODEL_1_EFFORT`, `MODEL_2_EFFORT`, `MODEL_TIMEOUT_MS`, `MOCK_MODEL=1`.

Every model step goes through `callModel()` in `server/model.js`. It runs `claude -p --output-format json --json-schema … --system-prompt …` with `CLAUDECODE` removed from the environment. To use a different provider, replace that one function.

## Layout

| Path | Contents |
|---|---|
| `server/model.js` | `callModel`, the provider function; model_1 / model_2 configurations |
| `server/prompts.js` | tool_1 compose: one prompt + output schema per model operation |
| `server/processes.js` | one function per process |
| `server/parse.js` | tool_1 extract/select: parsing model output, removing code, leak checks |
| `server/diff.js` | tool_2 static code analyzer (`matchLines`) and tool_1 assign (`assignChangeLabels`) |
| `server/normalize.js` | tool_1 modify (`normalizeCode`) |
| `server/cdocs.js`, `data/c_docs.json` | tool_3 Standard C Library documentation lookup (65 functions; rebuild with `npm run build:docs`) |
| `server/store.js` | server-side threads (hidden code is kept here only), feedback gate, `data/feedback.jsonl` |
| `public/` | single-page UI |

## Design → code map

| Process | Step | Code |
|---|---|---|
| 1 General Question (V2) | tool_1 compose | `composeGeneralPromptV2` (prompts.js) |
| | model_2 generate~ | `callModel` in `generalQuestionV2` (processes.js), route `POST /api/v2/general` |
| | tool_1 compose → general_thread | `newThread`/`appendToThread` (store.js) |
| 2 Generate Interactive Pseudocode | model_2 translate~ | `composeTranslatePrompt` + `translateToPseudocode`; route `POST /api/v2/pseudocode`, called automatically when `hasCode` |
| | tool_1 extract | `extractPseudocode`, with a C-syntax check (`cRatio`) and one retry |
| 3 Inspect Pseudocode Line | human select / tool_1 select | `pseudocodeView` → `inspectView` hover (app.js) |
| 4 Retrieve Function Documentation | tool_3 match | `matchFunctionDocs` (cdocs.js) |
| 5 Inspect Function Documentation | human select / tool_1 select | `functionList` + `showDoc` popover (app.js) |
| 6 Question from Code (V2) | specify → compose → generate~ → translate~ → extract | form + `questionFromCodeV2`, `composeContextPromptV2` |
| 7 Help Write Code (V2) | compose → generate~ → translate~ → extract | `helpWriteCodeV2`, `composeWriteCodePromptV2` |
| 8 Explain Code (V2) | compose → model_2 expand~ → extract | `explainCodeV2`, `composeExplainPromptV2`, `extractLineComments` |
| 9 Inspect Code Explanation | select / select | `explainedCodeView` (app.js) |
| 10 Help Fix Code (V2) | human specify | fix form (code + intended behaviour/error) |
| | tool_1 modify | `normalizeCode` |
| | tool_1 compose / model_2 modify~ | `composeFixPromptV2` / `helpFixCodeV2` |
| | tool_2 match | `matchLines` (LCS line alignment) |
| | tool_1 assign | `assignChangeLabels` → markers `/*#n KIND*/` + `code_change_labels` |
| | model_2 expand~ | `composeFixExplainPromptV2` (checked for leaks with `leaksCode`, one retry) |
| | tool_1 extract | `extractFixExplanations` |
| 11 Inspect Suggested Code Fix | select / select | `fixView` (highlighted lines and "+ code missing here" markers) |
| 12 Ask Follow-Up (V2) | specify → compose → generate~ → compose (loop) | `followUpSection` (app.js), `followUp` + `composeFollowupPromptV2` |
| 13 Use Suggested Follow-Up | select → modify → compose → generate~ → compose | suggestion chips fill the editable field; `suggested: true` → `composeSuggestedFollowupPrompt` |
| 14 Usefulness Feedback | human evaluate | `feedbackWidget` (app.js); `recordFeedback` (store.js); server returns 409 while a rating is pending |
| 15 General Question (V1) | compose → model_1 generate~ → extract → compose | `generalQuestionV1`, `composeGeneralPromptV1`, `extractKeywords` (`[[keyword]]` markup) |
| 16 Question from Code (V1) | specify → compose → generate~ | `questionFromCodeV1` |
| 17 Help Write Code (V1) | compose → model_1 decompose~ | `helpWriteCodeV1` |
| 18 Explain Code (V1) | compose → model_1 expand~ → extract | `explainCodeV1` |
| 19 Help Fix Code (V1) | compose → model_1 modify~ → tool_1 select | `helpFixCodeV1` (the fixed code is dropped on the server) |
| 20–22 Inline Code Exploration (V1) | select keyword → choose action → compose → model_1 generate~ | `keywordAnswer` menu (app.js); `inlineExploration` + `composeExamplePrompt` / `composeDocumentationPrompt` / `composeKeywordQuestionPrompt` |
| 23 Ask Follow-Up (V1) | specify → compose → generate~ → compose (loop) | `followUp` + `composeFollowupPromptV1` |
