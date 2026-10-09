# System X — a writing editor with variations and AI command buttons

![Screenshot of the rebuilt app](screenshot.webp)

Implements `design.json` (Human-AI grammar design, 7 processes).

## Run

```bash
npm install
npm run build      # type-check + bundle the frontend into dist/
npm start          # server on http://localhost:3001 (serves dist/ and /api)
# or, for development with hot reload: npm run dev  → http://localhost:5173
npm test           # unit tests (document model + output validation)
```

Every model step calls the locally installed Claude Code CLI (`claude -p --output-format json --json-schema …`,
started with `CLAUDECODE` removed) through one function, `callModel()` in `server/model.ts`. Replace that function to
swap the provider. Optional env: `MODEL` (passed as `--model`), `CLAUDE_BIN`, `PORT`.

`e2e/walk.cjs` is a Playwright walkthrough of all seven processes against a running server (Playwright is not a
project dependency; point `NODE_PATH` at an install of it).

## How to use

- **Draft with AI**: on any line type `@ai <instruction>` and press Enter. A suggestion appears in place. Edit the
  instruction and press Enter / *Regenerate* to try again (earlier rounds are kept: ‹ 1/2 ›). *Accept* inserts the
  shown suggestion; *Discard* (or Esc) leaves the document unchanged.
- **Variations**: select text and click *Create variations*. The segment is highlighted and keeps its original wording
  as the first alternative. *Clone* copies it; edit each copy in the sidebar.
- **Compare**: click a highlighted segment. Hover an alternative in the pop-up toolbar (or a card in the sidebar) to
  preview it in place; click to make it the shown version.
- **AI commands**: in the sidebar, click the card to revise (the *target*), write an instruction under *Revise with AI*
  and click *Generate & save as command*. A new alternative is added and a labelled command button is created. Click a
  command button (sidebar or pop-up toolbar) to apply it again; ✎ edits its label or instruction.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Draft Text with AI | `[human specify]` `@ai …` + Enter | `Editor.tryAiTrigger` (`src/editor.ts`) → `startDraft` (`src/model.ts`) |
| | `[model generate]~` → draft_candidate | `generateDraft` (`src/main.ts`) → `POST /api/draft` → `draftText` (`server/prompts.ts`) |
| | `[human modify]` loop back to draft_prompt | draft widget prompt field + *Regenerate* (`Editor.fillDraft`, `onDraftAction`) |
| 2 Insert AI-Drafted Text | `[human select]` accepted_text | *Accept* / *Discard* / ‹ › in draft widget |
| | `[tool compose]` document_1 → document_2 | `acceptDraft` (`src/model.ts`) |
| 3 Create and Manually Edit Variations | `[human select]` selected_text | selection → *Create variations* button (`onSelection`, `selBtn` in `src/main.ts`) |
| | `[tool modify]` → original_variation | `createVariationSet` |
| | `[tool expand]` → variations* | `cloneVariation` (`clone_`) |
| | `[human modify]` → variations_2 | sidebar textareas → `editVariation` |
| 4 Compare and Select Variations | `[human select]` chosen_variation | hover preview (`Editor.updateChip(setId, previewText)`), pills in `showToolbar`, sidebar *Show in document* |
| | `[tool modify]` → document_5 | `chooseVariation` (`choose_`) |
| 5 Create an AI command button | `[human select]` target_text | sidebar card click / focus (`ui.targetVarId`) |
| | `[human specify]` modifier_instruction | `#instruction` field |
| | `[model modify]~` → generated_variation | `runModify` → `POST /api/modify` → `modifyText` |
| | `[tool compose]` → variations_3 | `addVariation` |
| | `[model generate]~` → modifier_label | `createCommand` → `POST /api/label` → `labelInstruction` (+ `cleanLabel` validation) |
| | `[tool compose]` → modifier | `addModifier` |
| 6 Reuse an AI command button | `[human select]` target_text_2 + click | command buttons (`data-apply` in sidebar, `data-mod` in toolbar) |
| | `[model modify]~` | `applyModifier` → `runModify` → `modifyText` |
| | `[tool compose]` → variations_4 | `addVariation` |
| 7 Edit an AI command button | `[human modify]` modifier_1 → modifier_2 | ✎ form (`modifierHtml`, `submit` handler) → `updateModifier` |
