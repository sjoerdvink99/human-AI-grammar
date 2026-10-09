# System X

![Screenshot of the rebuilt app](screenshot.webp)

A question-answering tool that returns every answer as paragraphs with matching **node-link diagrams**. Entities and relations are
annotated inline by the model, parsed by deterministic tools, drawn per paragraph, merged across paragraphs, linked
between text and diagram, checked and repaired, extended by follow-up questions, and compared with alternative sources.
Built from `design.json` (Human-AI grammar, 19 processes). See `PLAN.md` for how the unnamed identifiers were interpreted
and `NOTES.md` for every decision the design left open.

## Run

Requires Node 20+ and a logged-in `claude` CLI on the PATH (it serves as the model provider).

```bash
npm install
npm run dev        # API on :8787 + Vite on http://localhost:5173
npm test           # unit tests for all deterministic tool steps
npm run build      # type-check + production bundle
npm start          # build, then serve app + API on http://localhost:8787
npx tsx scripts/smoke.ts   # with the server running: calls every model endpoint once
```

Environment: `MODEL` (passed as `--model` to claude), `CLAUDE_BIN` (path to the CLI), `PORT`.

## Model provider

Every model step goes through `callModel()` in `server/model.ts`. It runs `claude -p --output-format json --tools ""
--no-session-persistence --system-prompt …` with `CLAUDECODE` removed from the environment, and passes the prompt on stdin.
`callModelJson()` parses the JSON reply, checks it, and retries once with the error message. To use another
provider, replace the body of `callModel()`.

## Design → code

| Process | Grammar step | Code |
|---|---|---|
| 1 | `[tool compose]` r1+r2→r3 | `server/prompts.ts` `composeGeneratePrompt` |
| 1 | `[model generate]~` r3→r4* | `POST /api/generate` (`server/index.ts`), `App.generate` |
| 1,2,5,6,7,14,15 | `[tool extract]` r4*→r5*+r6*+r7* | `src/shared/extract.ts` `extractAll` (re-run on every r4 version) |
| 1,… | `[tool translate]` →r8* | `src/shared/graph.ts` `buildParagraphGraphs` |
| 2 | `[tool evaluate]` →r9* | `src/shared/evaluate.ts` `evaluateParagraphs` |
| 2 | `[tool compose]` →r10* | `composeRepairPrompt` |
| 2 | `[model modify]~` →r11* | `POST /api/repair` |
| 2 | `[tool modify]` →r4_2 | `src/shared/compose.ts` `applyRepairs`; runs automatically after every model edit (`App.repair`) and from **Validate & repair** |
| 3 | `[tool compose]` →r12*, `[model generate]~` →r13* | `composeSecondOpinionPrompt`, `POST /api/second-opinion`, **Compare sources → Get second opinion** |
| 3 | `[tool extract]`/`[tool translate]` →r14*…r17* | `ComparePanel` (`extractParagraph`, `buildParagraphGraphs`) |
| 4 | `[tool compose]` →r18*, `[model translate]~` →r19* | `composeFormalizePrompt`, `POST /api/formalize`, **Formalize claims** |
| 4 | `[tool translate]` r19*→r20* | `src/shared/formal.ts` `translateFacts` |
| 5 | `[human select]` r21, `[human specify]` r22 | click a node/link in a paragraph diagram → follow-up menu (`ParagraphCard`) |
| 5 | `[tool compose]` →r23, `[model generate]~` →r24, `[tool compose]` →r4_2 | `composeFollowUpPrompt`, `POST /api/followup`, `insertParagraphs` |
| 6 | `[human select]` r25 → … `[model expand]~` → `[tool compose]` | **Expand** button, `composeExpandPrompt`, `POST /api/expand`, `replaceParagraph` |
| 7 | `[human specify]` r28 → … `[model generate]~` → `[tool compose]` | **Add to the answer** buttons, `composeMorePrompt`, `POST /api/more`, `insertParagraphs` |
| 8 | `[human select]` node r31 → `[tool match]` → `[tool modify]` | `matchNode` (`src/shared/match.ts`), highlight in `GraphView` + `ParagraphText` |
| 9 | `[human select]` text span r36 → `[tool match]` → `[tool modify]` | mouse selection in `ParagraphText` → `matchSpan` |
| 10 | `[human specify]` r41 → `[tool select]` r42* → `[tool translate]` r43* | **Diagram filter** → `filterEntities`, `graphsFromSelectedEntities` |
| 11 | `[human select]` r44 → `[tool select]` r45+r46 | source switch in `ComparePanel` (`selectSource`) |
| 12 | `[human specify]` r47 → `[tool select]` r48* | **Plain text with marks / Annotated source** toggle |
| 13 | `[human select]` relation r49 → `[tool extract]` → `[tool modify]` | click a link or relation phrase → `extractRelation` |
| 14 | `[human select]` r54 → `[tool modify]` | **Delete** → `deleteParagraph` |
| 15 | `[human select]` r55+r56 → `[tool modify]` | **Move to…** → `moveParagraph` |
| 16 | `[human specify]` r57 → `[tool compose]` r58 | **Merged diagram** tab, "Merge nodes by" → `mergeGraphs` |
| 17 | `[human specify]` r59 → `[tool select]` r60* | "Show paragraphs that discuss the top N hub concepts" → `selectByHubs` |
| 18 | `[human select]` r61* → `[tool select]` r62* → `[tool compose]` r58_2 | paragraph checkboxes + **Merge selected** (`MergedView`) |
| 19 | `[human select]` r63 → `[tool match]` r64* → `[tool modify]` r65 | **Find entity** list → `matchEntityInMerged`, `focusGraph` |

Earlier versions of r4 are kept in **History** (with revert), because processes 2, 5, 6, 7, 14 and 15 all produce new versions.
