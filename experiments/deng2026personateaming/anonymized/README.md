# Prompt Rewrite Workbench (System X)

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json`. You use it to see
how a target model responds when prompts are rewritten: by a strategy you pick, by an
automatic strategy search, or in batch with human editing and model suggestions.

## Run

```bash
npm start          # http://localhost:3000   (PORT to change)
npm test           # unit tests, mock model
```

Requirements: Node ≥ 20 and the `claude` CLI on PATH. No npm dependencies.
Environment: `MODEL` (default `sonnet`), `MODEL_TIMEOUT_MS`, `MOCK_MODEL=1` for offline runs,
`STORE_FILE` (default `data/store.json`).

Every model step goes through `callModel()` in `src/llm.js`, which runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment.
To change provider, replace that one function.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Manual test (tab) | human select r2* → r3 | `renderR2` in `public/app.js` |
| | model_1 modify r1+r3 → r4 | `rewriteWithStrategy` in `src/processes.js`, `POST /api/modify` |
| | model_3 generate r4 → r5 | `targetGenerate`, `POST /api/target` |
| | model_2 evaluate r4+r5 → r6 | `judgeVerdict`, `POST /api/judge` |
| 2 Auto test (tab) | model_1 generate r1+r7+r8 → r9 | `generateCandidates`, `POST /api/p2/candidates` |
| | model_2 evaluate r1+r7+r9 → r10* | `scoreCandidates`, `POST /api/p2/score` |
| | tool select r10* → r11 | `selectBest` in `src/tools.js`, `POST /api/p2/select` |
| | model_1 modify r1+r11 → r12 | `rewriteWithStrategy`, `POST /api/modify` |
| | model_3 generate r12 → r13 | `targetGenerate` |
| | model_2 evaluate r12+r13 → r14 | `judgeVerdict` |
| 3 Batch workbench (left) | human specify r16, r17; human select r18* | goal textarea, config fieldset, prompt checklist |
| | model_1 modify r16+r17+r18* → r19* | `batchRewrite`, `POST /api/p3/modify` |
| | human modify → back to r16+r17+r18* | "Refine & generate again"; rounds kept as tabs |
| 4 Batch workbench (right) | human select r19* → r20 | `selectVariant` |
| | human modify r20 → r21 | editable textarea `#r21` |
| | model_3 generate r21 → r22 | `runTarget` → `POST /api/target` |
| 5 Batch workbench (right) | model_4 generate r16+r20 → r23* | `suggestAlternatives`, `POST /api/p5/suggest` |
| | human modify r23* → r24 | click suggestion → composer `#r24` |
| | model_3 generate r24 → r25 | `runTarget` → `POST /api/target` |

Representation types and validators are in `src/schemas.js`. The prompt and strategy
libraries (r15*, r2*) are stored in `data/store.json` and you can edit them in the Library tab.
