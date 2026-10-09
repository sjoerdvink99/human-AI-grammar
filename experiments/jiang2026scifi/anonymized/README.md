# System X — Concept map workbench

An implementation of the Human-AI grammar design in [`design.json`](design.json). The design gives only
the structure of four processes, so the app reads them as a **concept-map workbench for a tabular dataset**:
you build a hierarchy of concepts about a dataset (P1), grow it with suggestions grounded in the data (P2)
or in domain knowledge (P3), and turn concepts into computed features with generated, reviewed and
executed code (P4). See [PLAN.md](PLAN.md) for the interpretation and [NOTES.md](NOTES.md) for every
decision the design left open.

![Operationalize view](docs/screenshot-p4.png)

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in. No API key is used.

```bash
npm install
npm run dev        # server on :8787, client on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
```

A sample dataset (`public/sample-employees.csv`, synthetic) loads automatically; use **Load CSV…** to use your own.

Environment variables: `SYSTEMX_MODEL` (default `sonnet`), `SYSTEMX_MODEL_1`, `SYSTEMX_MODEL_2`
(per-role model override), `SYSTEMX_MODEL_TIMEOUT_MS`, `SYSTEMX_CLAUDE_BIN`, `PORT`.

## Checks

```bash
npm run typecheck && npm test     # unit tests for the tool steps, sandbox and JSON parsing
npm start & npm run e2e           # calls every model step of P2–P4 through the API
CHROME_PATH=/path/to/chromium npm run ui-smoke   # drives all four processes in a headless browser
```

## Model provider

Every `[model …]` step goes through `callModel()` in [`server/llm.ts`](server/llm.ts), which runs
`claude -p --output-format json --system-prompt … --tools ""` with `CLAUDECODE` removed from the
environment, then validates the JSON answer with a zod schema (one retry on invalid output).
Replace `runProvider()` to switch providers. `model_1` and `model_2` are separate roles (`MODEL_1`,
`MODEL_2` in [`server/processes.ts`](server/processes.ts)) with their own system prompts.

## Design → code

| Process | Transformation | Implementation |
| --- | --- | --- |
| P1 | `r1_1 -[human expand]-> r1_2` | "+" handle on each node (`src/client/components/ConceptMapView.tsx`), "Add child" form (`NodeEditor.tsx`), `addChild()` in `src/client/state.ts` |
| P1 | `r1_2 -[human modify]-> r1_3` | `NodeEditor.tsx`: label/description, linked columns, move, delete (`updateNode`, `moveNode`, `deleteNode`) |
| P2 | `[human select]` → r3_1 | click a node in `ConceptMapView.tsx` (tab "Suggest from data") |
| P2 | `[human specify]` → r4_1 | request form in `src/client/panels/DataSuggestPanel.tsx` |
| P2 | `[tool match]` → r5_1 | `matchNodeContext()` in `src/shared/tools.ts` |
| P2 | `[tool match]` → r6_1 | `matchDataEvidence()` in `src/shared/tools.ts` |
| P2 | `[model_1 extract]` → r7_1 | `extractDataFacets()` in `server/processes.ts` (`POST /api/p2/extract`) |
| P2 | `[model_1 generate]~` → r8_1* | `generateDataSuggestions()` (`POST /api/p2/generate`) |
| P2 | `[human modify]` → back to r1_2 + r2_1 + r3_1 + r4_1 | `SuggestionList.tsx` (edit / keep / discard) + `integrateSuggestions()`; "Suggest again" |
| P3 | `[human select]` → r3_2 | click a node (tab "Suggest from knowledge") |
| P3 | `[human specify]` → r9_1 | request form in `KnowledgeSuggestPanel.tsx` |
| P3 | `[tool match]` → r5_2 | `matchNodeContext()` |
| P3 | `[model_1 extract]` → r10_1* | `extractKeywords()` (`POST /api/p3/extract`) |
| P3 | `[model_1 expand]~` → r11_1* | `expandKeywords()` (`POST /api/p3/expand`) |
| P3 | `[model_1 generate]~` → r12_1* | `generateKnowledgeSuggestions()` (`POST /api/p3/generate`) |
| P3 | `[human modify]` → back | `SuggestionList.tsx` + `integrateSuggestions()`; "Suggest again" |
| P4 | `[human select]` → r13_1 | click a node (tab "Operationalize") |
| P4 | `[human specify]` → r14_1 | request form in `OperationalizePanel.tsx` |
| P4 | `[tool extract]` → r15_1 | `extractConceptSpec()` in `src/shared/tools.ts` |
| P4 | `[model_1 generate]~` → r16_1* | `generateCodeCandidates()` (`POST /api/p4/generate`) |
| P4 | `[model_2 evaluate]~` → r17_1 | `evaluateCodeCandidates()` (`POST /api/p4/evaluate`) |
| P4 | `[tool execute]` → back to r15_1 + r14_1 | `executeCandidate()` in `server/execute.ts` (`POST /api/p4/execute`); the loop check is `roundAccepted()` in `OperationalizePanel.tsx` (max 3 rounds, all kept) |

Representation types live in `src/shared/types.ts`, each commented with its design identifier.
