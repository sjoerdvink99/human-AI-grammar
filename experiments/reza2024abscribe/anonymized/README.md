# System X — writing with variation fields and AI modifiers

A web app implemented from the Human-AI grammar design in [`design.json`](design.json).
Plan: [`PLAN.md`](PLAN.md). Decisions the design left open: [`NOTES.md`](NOTES.md).

![screenshot](docs/screenshot.png)

## Run

Requires Node ≥ 18 and the Claude Code CLI (`claude`) on `PATH`, logged in. No npm dependencies.

```bash
npm start          # http://localhost:3000  (PORT=… to change)
npm test           # unit tests (state tools, prompt building, output validation)
npm run check      # syntax check
```

Optional env: `CLAUDE_MODEL` (passed as `--model`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.
All model calls go through `callModel()` in `server/model.js`; replace that one function to swap provider.

## How to use

1. **Generate text** (left): write a prompt, *Generate*; edit the prompt and *Generate again* — earlier rounds stay as numbered tabs.
2. Select part of the output (or nothing for all) and *Insert into document* — it goes in at the last document cursor.
3. Select text in the **document** and *Create variations from selection*: the span becomes a highlighted field with an original and an editable copy.
4. In **Variations** (right), edit variations and pick which one is *In document*.
5. Click a variation to select it, type an instruction, *Rewrite*: a new AI variation is added and the instruction is saved as a named **AI modifier**.
6. Click a modifier to apply it to the selected variation; ✎ edits it.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| P1 | `[human specify]` r2 | `#prompt` input handler, `public/app.js` |
| P1 | `[model generate]~` r1+r2→r3 | `generateText` in `server/operations.js`, `POST /api/generate` |
| P1 | `[human modify]` → back to r1+r2 (loop) | edit prompt / *Edit this prompt* + *Generate again*; rounds kept in `state.generation.rounds` |
| P2 | `[human select]` r4 | selection inside `#output` (or whole output), `renderGenerate` |
| P2 | `[tool compose]` r1_1+r4→r1_2 | `insertText` in `public/state.js` |
| P3 | `[human select]` r5 | `selectionchange` → `ui.docSel`, `public/app.js` |
| P3 | `[tool modify]` r1_2+r5→r1_3+r6 | `makeField` in `public/state.js` |
| P3 | `[tool expand]` r6→r7* | `expandVariations` in `public/state.js` |
| P3 | `[human modify]` →r1_4+r7_2* | editor `input` handler; variation textareas → `updateVariation` |
| P4 | `[human select]` r8 | *In document* radio, `renderVariations` |
| P4 | `[tool modify]` →r1_5 | `setActive` in `public/state.js` |
| P5 | `[human select]` r9 | click on a variation card → `ui.selectedVar` |
| P5 | `[human specify]` r10 | `#rewrite-form` |
| P5 | `[model modify]~` →r11 | `modifyVariation`, `POST /api/modify` |
| P5 | `[tool compose]` →r7_3 | `addVariation` |
| P5 | `[model generate]~` →r12 | `labelInstruction` + `validateLabel`, `POST /api/label` |
| P5 | `[tool compose]` →r13 | `makeModifier` |
| P6 | `[human select]` r9_2 + modifier click | `renderModifiers` `[data-apply]` → `rewrite(instruction, modifier)` |
| P6 | `[model modify]~` →r11_2 | `modifyVariation` |
| P6 | `[tool compose]` →r7_4 | `addVariation` |
| P7 | `[human modify]` r13_1→r13_2 | modifier edit form → `updateModifier` |
