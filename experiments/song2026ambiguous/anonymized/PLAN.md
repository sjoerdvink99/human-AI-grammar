# PLAN — System X

The design has one process, no goal, no descriptions, no representation descriptions, no references and no images:

```
(r1_1: artifact record)
-> [human select]
-> (r1_1: artifact record) + (r2_1: artifact visual)*
-> [model compose]~
-> (r1_1: artifact record) + (r3_1: artifact visual)
-> [human generate]
-> (r1_1: artifact record) + (r3_1: artifact visual) + (r4_1: artifact audio)*
```

Because nothing names the domain, I must infer what r1–r4 contain. Recommended default (taken, per experiment instructions):
**a picture-book page maker** ("Scene & Voice").

- `r1` — a *story page* record (title, page text, setting, mood, audience age). The thing being worked on throughout.
- `r2*` — the set of visual elements (illustrated cut-outs from a built-in library, plus user-uploaded images) the human picks for this page.
- `r3` — one composed scene illustration: the model arranges the chosen elements into a layout (background colours, positions, sizes, layering, caption) that fits the page record; deterministic code renders it to SVG.
- `r4*` — narration takes the human records themselves (microphone) reading the page over the scene.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| `page` (r1) | record `{title, text, setting, mood, age}` | story page fields; created by a form at the start of the process (the process *starts* from it) | `public/app.js` (`state.page`), `server/store.js` |
| `elements` (r2*) | array of `{id, name, kind:'library'|'upload', svg?|dataUrl?}` | the selected visuals, shown as a gallery | `public/app.js` (`state.elements`), `shared/library.js` |
| `scene` (r3) | record `{background, elements:[{id,x,y,scale,flip,z}], caption}` rendered to SVG | the composed illustration | `server/compose.js`, `shared/render.js` |
| `narrations` (r4*) | array of `{id, url, duration, createdAt}` audio/webm files | recorded takes | `public/app.js`, `server/server.js` (`data/audio/`) |

## Transformations

| # | Actor / op | Function / component | File |
| --- | --- | --- | --- |
| 1 | human select | `ElementPicker` — click cards in the library gallery (or upload) to toggle them into `elements` | `public/app.js` |
| 2 | model compose ~ | `POST /api/compose` → `composeScene(page, elements)` → `callModel()`; validated/repaired layout; UI shows loading, error, **Recompose**, and earlier compositions kept as thumbnails | `server/compose.js`, `server/model.js`, `public/app.js` |
| 3 | human generate | `NarrationRecorder` — MediaRecorder record/stop, list of takes with play/delete | `public/app.js` |

## Open choices (defaults taken)

- Model provider: Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed) behind `callModel()` in `server/model.js`.
- Stack: Node 20, no-dependency `node:http` server, vanilla JS ES-module frontend, `node:test` tests.
- Persistence: one JSON file per project in `data/projects/`, audio in `data/audio/`.
- Layout: three-column stepper (Page · Elements · Scene & Narration).
- Image generation: Claude can't emit raster images, so "compose" produces a structured layout over the selected elements, rendered by deterministic code (`shared/render.js`).
