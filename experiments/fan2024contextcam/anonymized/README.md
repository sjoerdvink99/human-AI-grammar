# System X: visual concept studio

![Screenshot of the rebuilt app](screenshot.webp)

This web app implements the Human-AI grammar design in `design.json`. The interpretation is in `PLAN.md`, and every decision the design left open is in `NOTES.md`.

## Run

```bash
npm install
npm run dev          # API on :8787 and Vite on :5173; open http://localhost:5173
# or
npm run build && npm start   # serves the built app and the API on :8787
```

Every model step calls the local Claude Code CLI (`claude -p --output-format json`, run with `CLAUDECODE` unset).
They all go through `callModel()` in `server/llm.ts`. Replace that function to swap the provider.
Optional environment variables: `MODEL` (passed as `--model`), `CLAUDE_BIN`, `PORT`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Modes

| Tab | Processes |
|---|---|
| Brief → Image | 1 (brief → ideas), 2 (idea → image + caption), 3 (edit loop), 4 (copy) |
| Remix an image | 5 |
| Profile ideas | 6 (document → profile), 7 (profile + request → ideas → concept) |

## Transformation → code map

| Process | Transformation | Server | UI |
|---|---|---|---|
| 1, 5, 7 | `[tool_1 extract]` | `tool1Extract` in `server/tool.ts` | `BriefFlow`, `RemixFlow`, `ProfileFlow` |
| 1, 5 | `[model_1 assign]` → r3/r4 (r3_2/r4_2) | `model1Assign` in `server/ops.ts` | `TermTable` in `src/components/ui.tsx` |
| 1 | `[model_1 select]` → r5 + r6 | `model1SelectPair` | `BriefFlow` |
| 5, 7 | `[model_1 select]` → r5_2 / r35 | `model1SelectOne` | `RemixFlow`, `ProfileFlow` |
| 1, 7 | `[model_2 generate]~` → r7* / r36* | `model2GenerateIdeas` | `IdeaList` |
| 5 | `[model_2 generate]~` → r25* | `model2GenerateEditIdeas` | `RemixFlow` |
| 2, 5, 7 | `[human select]` → r8 / r26 / r37 | — | `IdeaList` buttons |
| 2 | `[model_2 expand]~` → r9 | `model2Expand` | `BriefFlow` |
| 2 | `[model_3 expand]~` → r10 | `model3ExpandScene` | `BriefFlow` |
| 2 | `[human specify]` → r11 | — | style textarea in `BriefFlow` |
| 2 | `[model_4 translate]~` → r12 + r13 | `model4TranslatePrompts` | `BriefFlow` |
| 2 | `[model_6 generate]~` → r14 | `model6GenerateImage` | image column in `BriefFlow` |
| 2, 5 | `[model_8 translate]~` → r15 / r24 | `model8Describe` | `BriefFlow`, `RemixFlow` |
| 3 | `[human specify]` → r16 | — | edit textarea in `BriefFlow` |
| 3, 5 | `[model_3 expand]~` → r17 / r27 | `model3ExpandEdit` | `EditPipeline` |
| 3, 5 | `[model_4 select]` → r18 / r28 | `model4SelectEditType` | `EditPipeline` (`EditTypeChips`) |
| 3, 5 | `[model_4 translate]~` → r19 / r29 | `model4TranslateEdit` | `EditPipeline` |
| 3, 5 | `[model_7 modify]~` → r14 (loop) / r30 | `model7Modify` | `EditPipeline`, version strip in `BriefFlow` |
| 4 | `[human specify]` → r20 | — | `CopyPanel` |
| 4 | `[model_3 generate]~` → r21* | `model3GenerateCopy` | `CopyPanel` |
| 6 | `[model_5 extract]~` → r32 | `model5ExtractProfile` | `ProfileFlow` |
| 7 | `[model_3 expand]~` → r38 | `model3ExpandConcept` | `ProfileFlow` |

Each model role (`model_1` … `model_8`) has one system prompt, defined in `server/roles.ts`.
Model output is validated in `server/validate.ts`: scores in [0,1] for every term, selections only from terms in the record, edit types only from the fixed set, and profile fields as typed.
SVG output is sanitised in `shared/svg.ts`. An invalid output is retried once.
