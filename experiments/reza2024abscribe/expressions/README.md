# System X

![Screenshot of the rebuilt app](screenshot.webp)

A writing editor implemented from `design.json` (Human-AI grammar). You write a document, ask the AI to draft text at your cursor, turn any passage into a **variation field** that holds alternative versions, and ask the AI to rewrite variations. Every instruction you give is saved as a reusable, labelled **modifier** button.

## Run

```bash
npm start          # http://localhost:5173  (uses the local `claude` CLI for model steps)
npm run mock       # same UI, canned model replies (no CLI needed)
npm test           # unit tests for the document model, tools, and output validation
npm run check      # syntax check
```

Requires Node ≥ 20 and the Claude Code CLI on `PATH`, logged in. There are no npm dependencies. Optional environment variables: `PORT`, `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`, `MOCK_MODEL`.

All model calls go through `callModel()` in `server/llm.js`, which runs `claude -p --output-format json --tools ""` with `CLAUDECODE` removed from the environment. Replace that one function to change provider.

Browser walkthrough of all seven processes: `scripts/e2e.mjs`. It needs Playwright; see the header comment.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[human specify]` draft_prompt | `#draft-prompt` textarea (`public/app.js`, "P1") |
| 1 | `[model generate]~` draft_candidate | `POST /api/draft` → `generateDraft()` `server/prompts.js` |
| 1 | `[human modify]` → back to the prompt (loop) | edit the prompt, press **Regenerate**; rounds kept in `state.draftRounds` under "Earlier rounds" |
| 2 | `[human select]` accepted_text | select inside the candidate (or nothing, which takes all of it) |
| 2 | `[tool compose]` document_2 | `insertText()` `public/core.js`, from **Insert at cursor** |
| 3 | `[human select]` selected_text | select a span in `#editor`; `getDocSelection()` |
| 3 | `[tool modify]` document_3 + original_variation | `createField()` `core.js` (**Make variations**) |
| 3 | `[tool expand]` variations_1* | `expandVariations()` `core.js` |
| 3 | `[human modify]` variations_2* | variation card textareas, **+ Blank variation**, **Delete** |
| 4 | `[human select]` chosen_variation | **Use in document** on a card |
| 4 | `[tool modify]` document_5 | `chooseVariation()` `core.js` |
| 5 | `[human select]` target_text | **Target for AI** (or focus a card) |
| 5 | `[human specify]` modifier_instruction | "Ask AI…" input |
| 5 | `[model modify]~` generated_variation | `POST /api/modify` → `modifyText()` |
| 5 | `[tool compose]` variations_3* | `addVariation()` `core.js` |
| 5 | `[model generate]~` modifier_label | `POST /api/label` → `generateLabel()` (validated to 1–3 words) |
| 5 | `[tool compose]` modifier_1 record | `createModifier()` `core.js` |
| 6 | `[human select]` target_text_2 | target a card, then click a modifier button |
| 6 | `[model modify]~` generated_variation_2 | `runModify()` `app.js` → `/api/modify` with the modifier's instruction |
| 6 | `[tool compose]` variations_4* | `addVariation()` |
| 7 | `[human modify]` modifier_2 | "Modifier library": edit label and instruction, delete; `updateModifier()` |
