# System X — programming help for students

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar, 23 processes). It has two modes:

- **Assistant** (`model_2`): general questions with an example and documentation links, questions about code, pseudocode help, line-by-line code explanations, and bug fixes shown as an annotated diff.
- **Tutor** (`model_1`): conceptual answers you can highlight to explore further, questions about your code, task breakdowns, code explanations, and bug hints that never reveal the fix.

## Run

```bash
npm start                 # http://localhost:3000 — uses the local `claude` CLI for every model step
npm run start:mock        # same app with a canned mock model (no CLI calls)
npm test                  # unit tests for every deterministic tool step
npm run check             # syntax check
```

Requirements: Node ≥ 20 and an authenticated `claude` CLI on `PATH`. There are no npm dependencies.
Environment variables: `PORT`, `CLAUDE_MODEL` (passed as `--model`), `MODEL_TIMEOUT_MS`, `MOCK_MODEL=1`.

All model calls go through `callModel()` in `lib/llm.mjs`. It runs `claude -p --output-format json --json-schema … --system-prompt … --tools ""` with `CLAUDECODE` removed from the environment, then validates the structured output against the schema. Swap the provider there.

## Design → code map

Identifiers (`rN`) and process numbers match `design.json`. The server side is in `lib/processes.mjs`, the tools in `lib/tools.mjs`, and the human steps in `public/app.js`.

| Process | Transformation | Code |
|---|---|---|
| 1 | tool_1 compose (r2) | `composeGeneralPrompt` (processes.mjs) |
| 1 | model_2 generate~ (r3, r4, r5*, r6*) | `p1` → `callModel` |
| 1 | tool_1 compose (r7) | `composeCard` (tools.mjs) |
| 2 | model_2 translate~ (r8) | `translateCode` / `composeTranslatePrompt`; run automatically by `runP2` (app.js) after P1 |
| 2 | tool_1 extract (r9, r10*) | `extractLineExplanations` |
| 3 | human select (r11) → tool_1 select (r12) | `codeView` line click → `selectLine` (app.js) |
| 4 | tool_3 match (r14*) against r13 | `matchDocs` with `DOCS` (lib/docs.mjs), inside `p1` |
| 5 | human select (r15) → tool_1 select (r16) | keyword chip `data-act="doc"`; `selectDoc` (also `/api/p5`) |
| 6 | human specify (r18) → compose (r19) → generate~ → translate~ → extract | form "Question about code" → `p6` |
| 7 | compose (r27) → generate~ (r28, r29*) → translate~ → extract (r31, r32*) | form "Help write code" → `p7` |
| 8 | compose (r34) → model_2 expand~ (r35–r37) → extract (r38*) | form "Explain code" → `p8` / `explain` + `alignAnnotations` |
| 9 | human select (r39) → tool_1 select (r40) | `codeView` |
| 10 | human specify (r42) → tool_1 modify (r41_2) | form "Help fix code" → `normalizeCode` |
| 10 | compose (r43) → model_2 modify~ (r44, r45) | `p10` |
| 10 | tool_2 match (r46*) → tool_1 assign (r47_1, r48*) | `diffLines`, `assignLabels` |
| 10 | model_2 expand~ (r47_2) → tool_1 extract (r49*) | `p10` second call → `alignAnnotations` |
| 11 | human select (r50) → tool_1 select (r51) | `codeView` with labels |
| 12 | human specify (r52) → compose (r53) → generate~ (r54) → compose (r7 loop) | follow-up form → `/api/followup` → `followup` + `appendToThread` |
| 13 | human select (r55_1) → human modify (r55_2) → compose → generate~ → compose (r7_2) | suggestion chip fills the editable follow-up box → `followup` |
| 14 | human evaluate (r58) | 👍/👎 + comment → `/api/p14` → `data/evaluations.jsonl` |
| 15 | compose (r60) → model_1 generate~ (r61) → extract (r62, r63*) → compose (r64) | form "Ask the tutor" → `p15`, `extractKeyPoints`, `composeCard` |
| 16 | specify (r66) → compose (r67) → model_1 generate~ (r68) | `p16` |
| 17 | compose (r70) → model_1 decompose~ (r71*, r72) | `p17` |
| 18 | compose (r74) → model_1 expand~ → extract (r77*) | `p18` / `explain` |
| 19 | specify (r79) → compose (r80) → model_1 modify~ (r81, r82*) → tool_1 select (r82*) | `p19`, `selectHintsOnly`, `redactCode` |
| 20 | human select text (r83) → specify categorical (r84) → compose (r85) → generate~ (r86, r87) | selection popover "Show:" → `p20` |
| 21 | select (r88) → specify categorical (r89) → compose (r90) → generate~ (r91) | popover "Explain:" → `p21` |
| 22 | select (r92) → specify (r93) → compose (r94) → generate~ (r95) | popover "Ask about this…" → `p22` |
| 23 | specify (r96) → compose (r97) → generate~ (r98) → compose (r64 loop) | tutor follow-up → `followup` with role `model_1` |

Screenshots from a real-model run are in `docs/`.
