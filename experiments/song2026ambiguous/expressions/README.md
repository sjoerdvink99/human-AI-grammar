# Story Room (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A storytelling room: a group picks a few pictures, a model composes them into one scene,
and then people tell (record) spoken stories about that scene.

```bash
npm install
npm start          # http://localhost:3000  (needs the `claude` CLI on PATH)
npm test           # node --test, uses a mock model
MODEL_MOCK=1 npm start   # run without calling the model
```

Env vars: `PORT`, `DATA_DIR` (default `./data`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `MODEL_MOCK`.

## Design → code

Design (`design.json`):

```
(room_1: artifact record)
-> [human select]
-> (room_1: artifact record) + (images_1: artifact visual)*
-> [model compose]~
-> (room_1: artifact record) + (composite_image_1: artifact visual)
-> [human generate]
-> (room_1: artifact record) + (composite_image_1: artifact visual) + (stories_1: artifact audio)*
```

| Design element | Code |
| --- | --- |
| `room_1` (record) | `server/store.js` `createRoom` / room JSON; `state.room` in `public/app.js`; home form `renderHome()` |
| `images_1*` (visual collection) | `server/library.js` (built-in SVG cards in `public/library/`, uploads); `room.selectedImageIds` |
| `[human select]` | `public/app.js` `renderSelect()` → `PUT /api/rooms/:id/images` (`server/index.js`) |
| `[model compose]~` | `server/compose.js` `composeScene()` (prompt `buildComposePrompt`, validation `validateComposition`, `sanitizeSvgFragment`, `assembleSvg`) → `POST /api/rooms/:id/compose`; review/regenerate/accept in `renderScene()` → `POST /api/rooms/:id/composite/accept` |
| `composite_image_1` (visual) | SVG file in `data/files/comp_*.svg`; `room.compositeVersions[]`, `room.compositeImage` (the accepted one) |
| `[human generate]` | `public/app.js` `renderStories()` / `startRecording()` (MediaRecorder) → `POST /api/rooms/:id/stories` |
| `stories_1*` (audio collection) | `room.stories[]` + audio files in `data/files/story_*` |
| model provider | `server/model.js` `callModel()` — the only place the model is called (`claude -p --output-format json`, `CLAUDECODE` unset) |
