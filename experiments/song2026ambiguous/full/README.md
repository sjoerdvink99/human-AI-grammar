# Family Composite

![Screenshot of the rebuilt app](screenshot.webp)

Family members join a shared room, each add a personally meaningful image, a model weaves the images into one composite, and the family records the stories the composite brings up. Any member can then begin another round with new images; earlier rounds stay viewable.

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT, DATA_DIR, CLAUDE_BIN, MODEL_TIMEOUT_MS are optional env vars)
npm test             # unit tests (validation, sanitising, room lifecycle)
npm run check        # syntax check of all sources
```

Needs Node 20+ and the Claude Code CLI (`claude`) on the PATH and logged in. Open the app in two browsers (or one normal and one private window) to act as two family members. Recording stories needs microphone access (localhost counts as a secure origin).

## Design → code

Design: `design.json`, process "Collaborative image storytelling".

```
(room_1: artifact record) -> [human select] -> (room_1) + (images_1: artifact visual)*
  -> [model compose]~ -> (room_1) + (composite_image_1: artifact visual)
  -> [human generate] -> (room_1) + (composite_image_1) + (stories_1: artifact audio)*
```

| Design element | Implementation |
| --- | --- |
| `room` (artifact record) | `server/rooms.js` (room JSON: members, rounds); create/join in `server/index.js` `POST /api/rooms`, `/api/rooms/join`; lobby in `public/index.html#lobby` |
| `[human select]` → `images` * | file picker / drag-drop + caption in `public/app.js` (`chooseImage`, `#add-image`), `POST /api/rooms/:id/images`, `putImage()` in `server/rooms.js` (one image per member per round) |
| `[model compose]~` → `composite_image` | `POST /api/rooms/:id/compose` → `composeImages()` in `server/compose.js` (prompt, validation, sanitising, one retry) → `callModel()` in `server/model.js` (the single provider function: Claude Code CLI). Loading/error/“Try another composition” in `public/app.js` |
| `[human generate]` → `stories` * | browser recorder (MediaRecorder) in `public/app.js` (`#rec`, `#share-story`), `POST /api/rooms/:id/rounds/:n/stories`, `addStory()` |
| "begin another round" | `#new-round` → `POST /api/rooms/:id/rounds` → `startRound()`; round history strip `#rounds` |

Data lives in `data/<room>/room.json` plus `data/<room>/round-N/` (images, `composite-vK.svg`, stories).
