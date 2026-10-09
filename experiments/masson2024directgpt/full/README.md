# System X

![Screenshot of the rebuilt app](screenshot.webp)

Generate and edit text, code, and SVG images with natural-language prompts and direct manipulation. You can select passages or shapes to limit an edit, drag passages, shapes, or spots into the prompt as references, reuse past image prompts as toolbar commands, and undo or redo any change.

Built from [`design.json`](design.json) (Human-AI grammar design). The plan is in [PLAN.md](PLAN.md), and the decisions the design left open are in [NOTES.md](NOTES.md).

## Run

Requires Node ≥ 20 and the Claude Code CLI (`claude`), logged in.

```bash
npm start          # http://localhost:5178
npm test           # unit tests for the deterministic tool steps
npm run check      # syntax check
```

Optional environment variables: `PORT`, `CLAUDE_BIN`, `CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`.

## How to use

**Text & code tab**: type what to write and press Enter. Then:
- select a passage and type an instruction to rewrite only that passage;
- drag selected text into the prompt (or press **⤵ Reference in prompt**) to refer to passages by number;
- with nothing selected, type an instruction for the whole document;
- use **Undo**, **Redo**, or **Regenerate**.

A badge left of the prompt shows which operation will run.

**Vector image tab**: describe an image. Then:
- click a shape to select it (Shift-click to select several) and describe an edit;
- drag shapes or empty spots into the prompt as references (Alt-drag for an exact spot);
- each prompt with references is saved as a **command** in the toolbar. Click a command, then click new shapes or spots on the image to run it again.

## Provider boundary

Every model step goes through `callModel(system, user)` in [`server/model.js`](server/model.js). It runs `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed from the environment. To use another provider, replace only that function. Each model operation has its own system prompt in `OPERATIONS`.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 Generate text | `[model generate]~` text_instruction → text | `sendText` route 1 → op `generate_text` (`composeGeneratePrompt`, `cleanDocument`) |
| 2 Localized text editing | `[human select]` span | textarea selection → `captureSpan` (`public/app.js`) |
| | `[human specify]` local_instruction | text prompt bar |
| | `[tool compose]` → localized_prompt | `composeLocalizedPrompt` (`public/lib/core.js`) |
| | `[model modify]~` → replacement | op `modify_text_local`, `cleanReplacement` |
| | `[tool compose]` → text_2 | `spliceReplacement` |
| 3 Refer to text in a prompt | `[human specify]` + `[human select]` referents* | prompt bar + drag/drop chips (`dragstart` on `#doc`, `addTextRef`, `insertChip`) |
| | `[tool compose]` → referential_prompt | `composeReferentialPrompt` (⟦Rn⟧ delimiters) |
| | `[model modify]~` → text_3 | op `modify_text_referential`, `cleanDocument`/`stripDelimiters` |
| 4 Global text editing | `[human specify]` + `[model modify]~` | route 4 → `composeGlobalPrompt`, op `modify_text_global` |
| 5 Undo / redo | `[tool modify]` ×2 | `History.undo/redo`, `textUndo`/`textRedo`, Ctrl/Cmd-Z |
| 6 Generate vector image | `[model generate]~` → svg_1 | op `generate_svg` |
| | `[tool modify]` → svg_2 | `prepareSvg` = `extractSvg` + `sanitizeSvg` + `ensureUniqueIds`; `validateSvg` |
| | `[tool translate]` → drawing | `renderDrawing` |
| 7 Localized image editing | `[human select]` shapes* | click / Shift-click on canvas (`pointerup` handler) |
| | `[tool compose]` → image_edit_prompt | `composeImageEditPrompt` |
| | `[model modify]~` + `[tool translate]` | op `modify_svg` (`runSvgModify`), `renderDrawing` |
| 8 Refer to objects/locations | `[human specify]` + `[human select]` locations* | drag from canvas to prompt (`hitTest`, `insertChip`) |
| | `[tool compose]` → svg_prompt | `composeSvgPrompt` |
| | `[model modify]~` + `[tool translate]` | op `modify_svg`, `renderDrawing` |
| 9 Reuse prompt as command | `[tool translate]` draw_instruction → command | `abstractCommand`, `addCommand` (toolbar, localStorage) |
| | `[human select]` locations_2* | `activateCommand`, `pickCommandLocation` |
| | `[tool compose]` → reused_prompt | `fillCommand` + `composeSvgPrompt` |
| | `[model modify]~` + `[tool translate]` | op `modify_svg`, `renderDrawing` |
