# System X: voice to 3D scene

![Screenshot of the rebuilt app](screenshot.webp)

You speak a request for an object. The app then either **generates** the object (text → images → you pick one →
the background is removed → image → 3D) or **finds** it in a local 3D asset library. Either way the object is
placed in a 3D room, where you arrange it by hand.

Built from `design.json` (Human-AI grammar). See `PLAN.md` for the plan and `NOTES.md` for the decisions the design left open.

## Run

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
npm test           # unit tests for tool steps and output validation
npm run build      # type check + production bundle; then `npm start` serves it on :8787
```

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in. Every model step runs
`claude -p --output-format json` (with `CLAUDECODE` removed from the environment). Set `MODEL` to choose
the model (default `sonnet`) and `CLAUDE_BIN` to point at a different binary. For speech, use a browser with the
Web Speech API (Chrome, Edge or Safari). Anywhere else, a typed fallback is available.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 | `(r1 audio) -[tool_5 translate]-> (r2 language)` | `src/components/VoiceInput.tsx` (Web Speech API) |
| 2 | `r2 + r3 + r4 -[tool_1 compose]-> r5` | `tool1Compose` in `shared/tools.ts` |
| 2 | `r5 + r4 -[model_1 generate]~-> r6*` | `model1Generate` in `server/models.ts`, `POST /api/model1/generate`, candidate grid in `src/components/GeneratePanel.tsx` |
| 2 | `r6* -[human select]-> r7_1` | `select()` in `GeneratePanel.tsx` |
| 2 | `r7_1 -[tool_2 modify]-> r7_2` | `tool2Modify` in `src/lib/tool2Modify.ts` |
| 2 | `r7_2 + r4 -[model_2 generate]~-> r8` | `model2Generate` in `server/models.ts`, `POST /api/model2/generate` |
| 2 | `r8 + r4 -[tool_3 compose]-> r9_1` | `tool3Compose` in `shared/tools.ts`, called by `place()` in `src/App.tsx` |
| 2 | `r9_1 -[human modify]-> r9_2` | `SceneView.tsx` (drag/rotate gizmo), toolbar scale/delete in `App.tsx`; versions in `src/state.ts` |
| 3 | `r2 + r3 + r4 -[tool_1 compose]-> r10` | `tool1ComposeQuery` in `shared/tools.ts` |
| 3 | `r10 -[tool_4 execute]-> r11*` | `tool4Search` in `server/library.ts`, `GET /api/library/search`, thumbnails rendered by `renderThumbnail` (`src/lib/three.ts`) |
| 3 | `r11* -[human select]-> r12` | `select()` in `src/components/SearchPanel.tsx` |
| 3 | `r12 -[tool_4 execute]-> r13` | `tool4Fetch` in `server/library.ts`, `GET /api/library/asset/:id` |
| 3 | `r13 + r4 -[tool_3 compose]-> r14_1` | `tool3Compose` |
| 3 | `r14_1 -[human modify]-> r14_2` | same as r9 |

Representations: r3 = `Category` and r4/r9/r14 = `Scene` are in `shared/types.ts`, and so are r8/r13 = `Model3D` and r6/r7 = `SvgImage`.
The provider boundary is `callModel()` in `server/llm.ts`.
