# C Programming Assistant (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A teaching assistant for students who are learning C. It is built from `design.json`, which describes 23 processes. There are two
versions of the assistant (v1 and v2), and each version has five modes: General question, Question from code,
Help write code, Explain code, and Help fix code. Any code the model writes stays on the server. Students only see
pseudocode, hints, and explanations.

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

You need the `claude` CLI installed and logged in. All model steps go through `callModel()` in `server/model.ts`, which runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. These environment variables are optional:
`MODEL_1`, `MODEL_2` (default `sonnet`), `MODEL_TIMEOUT_MS`, `CLAUDE_BIN`, `PORT`.

`npm test` runs the unit tests for the deterministic tool steps. `npm run typecheck` runs the type checker.

## Design → code

| Process | Transformations | Code |
| --- | --- | --- |
| 1 General question (v2) | tool_1 compose → model_2 generate~ → tool_1 compose | `prompts.composeGeneralPromptV2`, `pipelines.generalV2`, `tools.composeThread` |
| 2 Hidden code → pseudocode | model_2 translate~ → tool_1 extract | `pipelines.pseudocodeFromToken` / `translateToPseudocode`, `tools.extractAnnotated` (UI starts it automatically after 1) |
| 3 Pseudocode line explanation | human select → tool_1 select | `LineExplainer` (hover/click), `selectExplanation` |
| 4 Function docs | tool_3 match | `cdocs.matchFunctionDocs` over `C_DOCUMENTATION_DATABASE` (`POST /api/v2/docs`) |
| 5 Function doc selection | human select → tool_1 select | `FunctionDocs` chips |
| 6 Question from code (v2) | human specify → compose → model_2 generate~ → model_2 translate~ → extract | `ContextQuestion` view, `pipelines.contextV2` |
| 7 Help write code (v2) | compose → model_2 generate~ → model_2 translate~ → extract | `HelpWrite` view, `pipelines.writeV2` |
| 8 Explain code (v2) | compose → model_2 expand~ → extract | `pipelines.explainV2`, `tools.extractNumberedExplanations` |
| 9 Code line explanation | human select → tool_1 select | `LineExplainer` with `kind="c"` |
| 10 Help fix code (v2) | human specify → tool_1 modify → compose → model_2 modify~ → tool_2 match → tool_1 assign → model_2 expand~ → tool_1 extract | `pipelines.fixV2`: `normalizeCode`, `composeFixPrompt`, `diffLines`, `assignLabels` + `annotateBuggyCode`, `extractNumberedExplanations` |
| 11 Fix location hint | human select → tool_1 select | `LineExplainer` with `labels` |
| 12 Follow-up (loop) | human specify → compose → model_2 generate~ → compose | `ThreadView`, `pipelines.followup(…, suggested=false)` (thread version unchanged) |
| 13 Suggested follow-up | human select → human modify → compose → model_2 generate~ → compose | suggestion chips fill an editable box, then `followup(…, suggested=true)` (thread version + 1) |
| 14 Usefulness feedback | human evaluate | 👍/👎 + comment per answer → `POST /api/v2/feedback` → `data/feedback.jsonl` |
| 15 General question (v1) | compose → model_1 generate~ → tool_1 extract → compose | `pipelines.generalV1`, `tools.extractKeywords` (`[[keyword]]` markup) |
| 16 Question from code (v1) | human specify → compose → model_1 generate~ | `pipelines.contextV1` |
| 17 Help write code (v1) | compose → model_1 decompose~ | `pipelines.writeV1` (subgoals + pseudocode) |
| 18 Explain code (v1) | compose → model_1 expand~ → extract | `pipelines.explainV1` |
| 19 Help fix code (v1) | human specify → compose → model_1 modify~ → tool_1 select | `pipelines.fixV1`, `tools.selectSuggestions` |
| 20 Keyword example | human select → human specify (minimal/realistic) → compose → model_1 generate~ | `KeywordAnswer`, `pipelines.keywordExample` |
| 21 Keyword documentation | human select → human specify (summary/full) → compose → model_1 generate~ | `KeywordAnswer`, `pipelines.keywordDocs` |
| 22 Keyword question | human select → human specify → compose → model_1 generate~ | `KeywordAnswer`, `pipelines.keywordQuestion` |
| 23 Follow-up v1 (loop) | human specify → compose → model_1 generate~ → compose | `ThreadView`, `pipelines.followup` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
