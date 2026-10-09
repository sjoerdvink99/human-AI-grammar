# System X — writing assistant

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json` (11 processes). See `PLAN.md` for the plan and
`NOTES.md` for every decision the design left open.

## Run

```bash
npm install
npm run dev        # API on :3001 (tsx watch) + Vite client on :5173 → open http://localhost:5173
npm test           # vitest: deterministic tools + output parsing
npm run typecheck
npm run build && npm start   # production: one server on :3001 serving dist/
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from the env).
`MODEL_1` (default `sonnet`) and `MODEL_2` (default `haiku`) choose the models; `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`
are optional. To swap provider, change `complete()` in `server/model.ts`; everything goes through `callModel()`.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `[model_2 generate]~` brief r1 → suggestions r2* | `suggestBrief` (`server/operations.ts`), `/api/brief/suggest`, `BriefPanel.tsx` |
| 1 | `[human modify]` r1 (loop back, "Suggest again", earlier rounds kept) | `BriefPanel.tsx` fields + Use / + buttons |
| 2 | `[tool_1 compose]` r1 + r3 → r4 | `composePrompt` (`shared/tools.ts`), `/api/compose` |
| 2 | `[model_1 generate]~` r4 → document r5 | `generateDraft`, `/api/draft` |
| 3 | `[human modify]` r5_1 → r5_2 | `DocumentView.tsx` (✎ paragraph edit, title double-click, add/delete); versions in `state.ts` |
| 4 | `[human select]` span r6 → `[model_2 generate]~` r7* → `[human select]` r8 → `[human modify]` | `DocumentView` selection, `RewritePanel.tsx`, `rewriteAlternatives`, `CandidatePicker` (`common.tsx`) |
| 5 | as 4 plus `[human specify]` r10 | `RewritePanel.tsx` instruction field, `rewriteAlternatives(…, instruction)` |
| 6 | `[human select]` r13 → `[model_2 evaluate]~` r14 + r15* → `[model_2 modify]~` r16* | `CritiquePanel.tsx`, `critique`, `refineCritiques`, `/api/critique`, `/api/critique/refine` |
| 7 | `[model_1 generate]~` r17* → `[human select]` r18 → `[human modify]` | `CritiquePanel.tsx`, `reviseFromCritique`, `/api/critique/revise` |
| 8 | `[model_1 generate]~` r19* → `[model_1 assign]` r20* → `[tool_2 translate]` r21 | `ThemesPanel.tsx`, `generateLabels`, `assignLabels`, `translateThemeMap` (`shared/tools.ts`), `ThemeMap.tsx` |
| 9 | `[human modify]` r19_1 → r19_2 | `ThemesPanel.tsx` label editor, `setLabels` in `state.ts` |
| 10 | `[human select]` label r22 → `[model_1 generate]~` r23* → select r24 → modify | `ThemesPanel.tsx` "Strengthen this theme", `reviseForLabel`, `/api/labels/revise` |
| 11 | `[human select]` label r25 → `[model_1 evaluate]~` r26* → select r27 → modify | `ThemesPanel.tsx` "Evaluate this theme", `evaluateForLabel`, `/api/labels/evaluate` |

Representation ids (`r1`, `r16*`, …) are shown as small grey tags in the UI so each can be traced to the design.
