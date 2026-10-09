# System X

![Screenshot of the rebuilt app](screenshot.webp)

A writing editor with an AI assistant that records how AI text entered the document, and a
reader view that shows that history to different kinds of readers as an annotated document.
Built from `design.json` (Human-AI grammar design).

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # tool-step unit tests
npm run check        # syntax check of all modules
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE`
removed from the environment). The provider boundary is `callModel()` in `server/llm.js`.
Environment: `PORT`, `STORE_FILE` (default `data/store.json`), `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`.

## Using it

1. **Write** tab — type a draft, ask the assistant, then *Insert at cursor* / *Replace selection*
   (or copy-paste) its output and edit it. AI-origin text is tinted. Click **Publish for readers**.
2. **Read** tab — pick a reader role. The annotated document highlights AI text by how closely
   this reader should look at it (dashed = the writer revised it).
3. Click **✦ prompt** to see the prompt behind a passage, **✎ revised** to compare the original
   AI output with what the writer kept.
4. Select text and click **+ Rationale** to attach a margin note.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | human specify | prompt form, `generate()` in `public/write.js` |
| 1 | model_1 generate~ | `model1Generate()` in `server/models.js` (POST `/api/generate`) |
| 1 | human modify | `insertOutput()`, `trackChange()` and paste handling in `public/write.js` |
| 1 | tool_1 extract | `tool1Extract()` in `server/tools.js` (POST `/api/publish`) |
| 2 | tool_2 select | `tool2Select()` in `server/tools.js` |
| 2 | model_2 assign | `model2Assign()` in `server/models.js` |
| 2 | tool_2 assign | `tool2AssignEncoding()` in `server/tools.js` |
| 2 | tool_2 compose | `tool2Compose()` in `server/tools.js` (POST `/api/view`) |
| 2–5 | tool_3 translate | `tool3Translate()` in `public/annotated.js` |
| 3 | human select (prompt_mark) | click handler on `.mark.prompt` in `public/annotated.js` |
| 3 | tool_3 extract → prompt | `tool3ExtractPrompt()` in `public/annotated.js` |
| 4 | human select (revision_mark) | click handler on `.mark.revision` in `public/annotated.js` |
| 4 | tool_3 extract → ai_output | `tool3ExtractOutput()` in `public/annotated.js` |
| 5 | human select (annotation_target) | `onSelection()` in `public/annotated.js` |
| 5 | human generate (rationale) | rationale form, `saveRationale()` in `public/annotated.js` |
| 5 | tool_2 modify | `tool2Modify()` in `server/tools.js` (POST `/api/annotate`) |

See `PLAN.md` for the representation table and `NOTES.md` for decisions the design left open.
