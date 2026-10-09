# System X

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of `design.json` (Human-AI grammar, 19 processes). You ask a question. The model
answers in paragraphs with inline entity and relationship annotations. Each paragraph is drawn as a
node-link diagram beside its text, and you explore and edit the answer through the text and the diagrams together.

## Run

```bash
npm start            # http://localhost:5173  (PORT=... to change)
npm test             # unit tests for the deterministic tools
npm run check        # syntax check of all modules
```

Needs Node ≥ 20 and the Claude Code CLI (`claude`) on `PATH`, logged in. There are no npm dependencies.
Every model step goes through `callModel()` in `server/model.js`. That function runs
`claude -p --output-format json` with `CLAUDECODE` removed from the environment. Replace its body to
use another provider. Optional env vars: `SYSTEMX_MODEL`, `SYSTEMX_MODEL_TIMEOUT_MS`, `CLAUDE_BIN`.

## Using it

- **Ask** a question. Open **Annotation rules** to edit the instructions given to the model.
- **Click a node** to highlight its mentions in the text. The node action bar then offers
  *Explain more / Give examples / Related concepts* (adds a paragraph), *Collapse leaves*, *Trim*, and *Merge into…*
  (after that, click the target node).
- **Click an edge**, or **click or drag-select text**, to highlight the matching text and graph elements.
- Toolbar: **Annotations** (Highlighted / Plain / Raw), **Relationships** (All / Salient only),
  **Detail** (Full text / Summary / Outline), and **Merge diagrams / Split diagrams**.
- In merged view, the checkboxes include or exclude paragraphs, and hovering a paragraph highlights its nodes.
- **＋ Expand paragraph** on each paragraph and **＋ Add a paragraph** at the end.

## Design → code map

| P | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool compose]` question + annotation_rules → initial_prompt | `composeInitialPrompt` — server/prompts.js |
| 1 | `[model generate]~` → annotated_paragraphs* | `POST /api/generate` — server/server.js → `callModel` server/model.js |
| 1 | `[tool extract]` → paragraphs, entities, relationships | `extract` — shared/annotation.js |
| 1 | `[tool translate]` → diagrams* | `translateDiagrams` — shared/annotation.js; drawn by `renderDiagram` public/diagram.js |
| 2 | `[tool evaluate]` → annotation_errors* | `evaluateAnnotations` — shared/annotation.js, called in `commitAnnotated` public/app.js |
| 2 | `[tool compose]` → correction_prompts* | `composeCorrectionPrompt` — server/prompts.js |
| 2 | `[model modify]~` → corrected_sentences* | `POST /api/correct` — server/server.js |
| 2 | `[tool modify]` → annotated_paragraphs_2 | `applyCorrections` — shared/annotation.js |
| 3 | `[tool compose]` / `[model generate]~` summaries | `composeSummaryPrompt`, `POST /api/summarize`; `ensureSummaries` public/app.js |
| 3 | `[tool extract]` / `[tool translate]` summary diagrams | `extract`, `translateDiagrams` in `ensureSummaries` |
| 4 | `[tool compose]` / `[model translate]~` markdown outlines | `composeOutlinePrompt`, `POST /api/outline`; `ensureOutlines` |
| 4 | `[tool translate]` markdown → outlines | `translateOutline` — shared/annotation.js |
| 5 | `[human select]` node, `[human specify]` request | `onNodeClick`, `nodeActions` — public/app.js |
| 5 | `[tool compose]` / `[model generate]~` node expansion | `composeNodePrompt`, `POST /api/expand-node` |
| 5 | `[tool compose]` insert, extract, translate (loop) | `expandNode` → `commitAnnotated` |
| 6 | `[human select]` paragraph, `[model expand]~`, compose | `expandParagraph`; `composeParagraphExpansionPrompt`, `POST /api/expand-paragraph` |
| 7 | `[human specify]`, `[model generate]~`, compose | `addParagraph`; `composeAdditionalParagraphPrompt`, `POST /api/add-paragraph` |
| 8 | `[human select]` graph element, `[tool match]`, `[tool modify]` | `onNodeClick`/`onEdgeClick` → `matchGraphElement`; highlight classes in `render` |
| 9 | `[human select]` text span, `[tool match]`, `[tool modify]` | mouseup handler in `renderParagraphText` → `matchTextSpan` |
| 10 | `[human specify]` saliency, `[tool select]`, `[tool translate]` | toolbar → `filterBySaliency` → `translateDiagrams` (`recomputeDiagrams`) |
| 11 | `[human select]` detail view, `[tool select]` | Detail toolbar → `renderRows` |
| 12 | `[human specify]` visibility, `[tool select]` | Annotations toolbar → `renderParagraphText` |
| 13 | `[human select]` node, `[tool extract]` leaves, `[tool modify]` | *Collapse leaves* → `collapseLeaves` → `collapseInfo` |
| 14 | `[human select]` node, `[tool modify]` + extract/translate | *Trim* → `trimEntity` → `commitAnnotated` |
| 15 | `[human select]` source + target, `[tool modify]` | *Merge into…* → `mergeEntities` → `commitAnnotated` |
| 16 | `[human specify]` merge, `[tool compose]` | *Merge diagrams* → `composeMergedDiagram` in `renderMerged` |
| 17 | `[human specify]` split, `[tool select]` | *Split diagrams* → per-paragraph `state.diagrams` |
| 18 | `[human select]` hidden paragraphs, `[tool select]`, `[tool compose]` | checkboxes in `renderMerged` → `composeMergedDiagram(diagrams, hidden)` |
| 19 | `[human select]` paragraph, `[tool match]`, `[tool modify]` | hover in `renderMerged` → `paragraphNodes` |

See PLAN.md for the representation table and NOTES.md for the decisions the design left open.
Screenshots from a walkthrough are in `docs/`.
