# System X — LLM answers as synchronized text and node-link diagrams

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design, 19 processes). The user asks a question. The model answers with inline entity and relationship annotations, and the app parses them into readable text plus one interactive diagram per paragraph. You can then explore, correct, and reorganize the answer through those diagrams.

## Run

```bash
npm start            # http://localhost:5173 — uses the local Claude Code CLI (claude -p)
npm run start:mock   # same UI with a deterministic offline stand-in model
npm test             # unit tests (node:test)
npm run typecheck    # tsc --checkJs over public/ (downloads TypeScript through npx)
```

Requirements: Node ≥ 20 and a logged-in `claude` CLI on `PATH`. There are no npm dependencies.
Environment variables: `PORT`, `CLAUDE_MODEL` (passed as `--model`), `CLAUDE_BIN`, `MODEL_CONCURRENCY` (default 4), `MODEL_TIMEOUT_MS`, `MOCK_MODEL=1`.

Every model call goes through `callModel()` in `server/llm.js`. It spawns `claude -p --output-format json --tools "" --no-session-persistence` with `CLAUDECODE` removed from the environment. To change the provider, replace that one function.

## How to use it

- **Ask** a question. Paragraphs appear with their diagrams, and each paragraph then gets annotation repair, a summary, and an outline in the background (spinners on the tabs).
- **Hover** a node, edge, or highlighted phrase to see its counterpart in the text and in every diagram. Click one to pin the highlight.
- **Click a node** to open its toolbar: *Explain*, *Examples*, *Collapse/Expand*, *Trim*.
- **Drag** one node onto another to merge two entities that refer to the same thing.
- **Toolbar** at the top: *Split / Merged diagram*, *All relationships / High saliency only*, *Show inline annotations*.
- **Per paragraph**: the *Original / Summary / Outline* tabs and *Tell me more*. Below the last paragraph: *+ Add paragraph*. In merged view, a *show in diagram* checkbox per paragraph, and hovering a paragraph highlights its nodes in green.

## Code layout

| file | role |
|---|---|
| `server.js` | static files + `POST /api/<op>` |
| `server/api.js` | one handler per model operation: compose prompt → `callModel` → validate output |
| `server/llm.js` | `callModel()` — the only provider-specific code |
| `server/mockModel.js` | offline stand-in (`MOCK_MODEL=1`) |
| `public/lib/annotation.js` | annotation parser, evaluator, and editors (extract / evaluate / modify) |
| `public/lib/graph.js` | diagram construction, filters, merging, collapse, and layered layout |
| `public/lib/diagramView.js` | SVG rendering |
| `public/lib/prompts.js` | `ANNOTATION_RULES` and one prompt composer per model operation |
| `public/lib/markdown.js` | outline Markdown → HTML |
| `public/app.js` | application state (named after design identifiers) and all interactions |

## Design → code map

| process | step | implemented by |
|---|---|---|
| 1 Generate annotated response and diagrams | `[tool compose]` question + annotation_rules → initial_prompt | `composeInitialPrompt`, `ANNOTATION_RULES` (`public/lib/prompts.js`) |
| | `[model generate]~` | `handlers.generate` (`server/api.js`) → `callModel` |
| | `[tool extract]` | `splitParagraphs`, `parseParagraph` (`public/lib/annotation.js`) |
| | `[tool translate]` | `buildDiagram`, `layoutDiagram` (`graph.js`), `renderDiagramSVG` (`diagramView.js`) |
| 2 Automatically correct annotations | `[tool evaluate]` | `findAnnotationErrors` (`annotation.js`), run in `completeParagraph` (`app.js`) |
| | `[tool compose]` | `composeCorrectionPrompt` |
| | `[model modify]~` | `handlers.correct` with JSON validation (`validateCorrections`, `public/lib/json.js`) |
| | `[tool modify]` / extract / translate | `replaceSentences`, then re-render |
| 3 Summaries and simplified diagrams | compose / `[model generate]~` | `composeSummaryPrompt`, `handlers.summary` |
| | `[tool extract]` / `[tool translate]` | `sanitizeSummary` (keeps only existing ids and `$H` relationships), `parseParagraph`, `buildDiagram` |
| 4 Outlines | compose / `[model translate]~` / `[tool translate]` | `composeOutlinePrompt`, `handlers.outline`, `renderMarkdown` |
| 5 Explore concepts | `[human select]` node, `[human specify]` explain/examples | node click + node toolbar (`app.js`) |
| | compose / `[model generate]~` / compose | `composeNodePrompt`, `handlers.node`, `appendToParagraph` in `exploreNode`; then processes 2–4 rerun |
| 6 Expand a paragraph | select “Tell me more” / compose / `[model expand]~` / compose | `tellMeMore`, `composeExpandPrompt`, `handlers.expand`, `appendToParagraph` |
| 7 Add a paragraph | specify “+ Add paragraph” / compose / `[model generate]~` / compose | `addParagraph`, `composeAddParagraphPrompt`, `handlers['add-paragraph']` |
| 8 Text from diagrams | select node/edge / `[tool match]` / `[tool modify]` | `mouseover` + click handlers, `applyHighlight` (`app.js`) |
| 9 Diagrams from text | select span / match / modify | same handlers on `.ent` / `.rel` spans |
| 10 Saliency filter | specify / `[tool select]` / translate | toolbar toggle, `filterBySaliency` |
| 11 Detail levels | select tab / `[tool select]` | Original/Summary/Outline tabs, `textBlockHTML`, summary diagram in `render` |
| 12 Annotation visibility | specify / select | “Show inline annotations” → `renderTextHTML` raw branch |
| 13 Collapse | select node + Collapse / `[tool extract]` / `[tool modify]` | `collapseLeaves`, `viewDiagram`, faded spans/sentences |
| 14 Trim | select node + Trim / `[tool modify]` | `trimNode` → `trimEntity` |
| 15 Merge co-referenced entities | drag node onto node / `[tool modify]` | pointer handlers → `mergeNodes` → `mergeEntities` |
| 16 Merge paragraph diagrams | specify “Merged diagram” / `[tool compose]` | `mergeDiagrams` |
| 17 Split merged diagram | specify “Split diagrams” / `[tool select]` | mode toggle |
| 18 Filter paragraphs in merged diagram | select / select / compose | “show in diagram” checkbox → `hidden_paragraphs` → `mergeDiagrams` |
| 19 Highlight a paragraph in merged diagram | select (hover block) / match / modify | `applyHighlight(…, paraHighlight)` → `.hl-para` |

Screenshots from a real run are in `docs/`.
