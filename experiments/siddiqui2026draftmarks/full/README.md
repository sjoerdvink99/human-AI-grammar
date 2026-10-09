# System X — writing-process marks for human-AI co-writing

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design). Writers draft in a Lexical editor with an AI assistant; the system records the prompts, AI outputs, regenerations, discards and edits, and readers open the finished document with visual marks — **masking tape**, **smudges**, **eraser crumbs**, **residual glue** — at a level of detail that depends on whether they are a teacher, an academic reviewer, or a general reader.

## Run

```bash
npm install
npm run dev        # API on :3001, web app on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
npm run seed       # optional: adds a hand-made demo document (no model calls)
npm test           # unit tests for tool_1 / tool_2 / model_2 validation
```

Model steps call the locally installed Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the environment). The provider is swapped in one place: `callModel()` in `server/llm.ts`. Optional env: `CLAUDE_MODEL`, `PORT`, `DATA_DIR`, `MOCK_MODEL=1` (canned outputs).

`scripts/ui-walkthrough.cjs` drives all five processes in a headless browser against a running server (needs Playwright on `NODE_PATH`).

## Design → code

| Process | Step | Implementation |
|---|---|---|
| 1 Capture co-writing history | `[human specify]` prompt | `src/writer/AiPanel.tsx` (prompt box; the current selection is captured as context) |
| | `[model_1 generate]~` | `POST /api/docs/:id/interactions` → `server/model1_generate.ts` → `callModel`; loading state, **Regenerate**, **Discard**, **Insert** / **Replace selection** in `AiPanel.tsx` |
| | `[human modify]` | editing in Lexical (`src/writer/WriterView.tsx`); AI text is a `ProvenanceTextNode` (`src/writer/ProvenanceTextNode.ts`) that keeps its origin through edits and splits |
| | `[tool_1 extract]` | autosave `PUT /api/docs/:id` → `extractHistory()` in `server/tool1_history.ts` (versioned snapshots + `editor_history` graph) |
| 2 Stakeholder-specific visualization | trigger: reader opens doc, picks `reader_role` | `src/reader/ReaderView.tsx` |
| | `[tool_2 select]` | `selectRelevantTraces()` in `server/tool2_traces.ts` |
| | `[model_2 assign]` | `assignFeedbackLabels()` in `server/model2_feedback.ts` (teacher + reviewer; fixed label set enforced in `parseLabels`) |
| | `[tool_2 assign]` | `assignEncodings()` |
| | `[tool_2 compose]` | `composeSchema()` → `ProcessSchema` (`shared/types.ts`) |
| | `[tool_3 translate]` | `src/reader/AnnotatedDocument.tsx` |
| 3 Reveal writing prompts | `[human select]` eraser crumbs → `[tool_3 extract]` → `[tool_3 translate]` | `AnnotatedDocument.tsx` (`prompt_mark` → `.ghost-prompt` ghost text) |
| 4 Reveal previous AI generations | `[human select]` tape / glue → `[tool_3 extract]` → `[tool_3 translate]` | `AnnotatedDocument.tsx` (`revision_mark` → `.ghost-earlier` / `.ghost-discarded`) |
| 5 Annotate writing rationale | `[human select]` mark, `[human generate]` rationale | `src/writer/PreviewAnnotate.tsx` (Writer → *Preview & annotate*) |
| | `[tool_2 modify]` | `POST /api/docs/:id/rationale` → `modifySchemaWithRationale()` |
| | `[tool_3 translate]` | re-render; readers see blue ghost text next to the prompt |
