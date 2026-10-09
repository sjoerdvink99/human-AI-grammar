# Scene & Voice (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A picture-book page maker built from `design.json`. You write a story page, pick illustrated cut-outs, a model composes them into one scene, and you record yourself narrating it.

## Run

```bash
npm start          # http://localhost:5173  (PORT=… to change)
npm test           # unit tests (node:test, no model calls)
npm run check      # syntax check of all modules
```

Requires Node ≥ 20 and the `claude` CLI on `PATH` (override with `CLAUDE_BIN`). No npm dependencies. Data is stored in `data/` (`DATA_DIR` to change).

## Design → code

```
(r1_1: artifact record) -> [human select] -> (r1_1) + (r2_1: artifact visual)*
  -> [model compose]~ -> (r1_1) + (r3_1: artifact visual)
  -> [human generate] -> (r1_1) + (r3_1) + (r4_1: artifact audio)*
```

| Identifier | Meaning here | Code |
| --- | --- | --- |
| `r1` artifact record | story page `{title, text, setting, mood, age}` | `state.project.page` in `public/app.js`; form in panel 1 |
| `r2*` artifact visual | selected cut-outs (library or uploaded) | `state.project.elements`; `shared/library.js`; `cleanElements` in `server/server.js` |
| `r3` artifact visual | composed scene (layout record rendered to SVG); every composition kept as a version | `server/compose.js` (`validateScene`), `shared/render.js` (`renderSceneSvg`) |
| `r4*` artifact audio | recorded narration takes | `state.project.narrations`; `data/audio/` |

| Step | Implementation |
| --- | --- |
| `[human select]` | panel 2: click library cards / upload an image to toggle into the tray (`toggleLibrary`, `setElements` in `public/app.js`) |
| `[model compose]~` | panel 3 "Compose / Recompose scene" → `POST /api/projects/:id/compose` → `composeScene()` → `callModel()` (`server/model.js`, Claude Code CLI). Output is validated/repaired so exactly the selected elements are placed. Loading state, error message, recompose, and version thumbnails handle the generative output. |
| `[human generate]` | panel 4 "Record" → MediaRecorder → `POST /api/projects/:id/narrations`; takes listed with playback and delete |

The model provider is isolated in `callModel()` in `server/model.js`; replace that function to use another provider.
