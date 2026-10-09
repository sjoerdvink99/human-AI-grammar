# Plan — System X (family composite storytelling)

Design: one process, `room_1 -> [human select] -> room_1 + images_1* -> [model compose]~ -> room_1 + composite_image_1 -> [human generate] -> room_1 + composite_image_1 + stories_1*`. No references, no images in the design.

## Stack (repository was empty)
- Backend: Node 20 + Express, `multer` for uploads. Persistence: one JSON file per room plus an uploads folder under `data/` (no DB).
- Frontend: a single static page (vanilla HTML/CSS/JS, no build step), served by Express. Multi-user sync by polling the room every 2 s.
- Model: the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env) behind one function `callModel()` in `server/model.js`.

## Representations
| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| `room` | artifact record | `{id, code, name, members[], rounds[], createdAt}` — the shared session; each round holds its images, composite, stories | `server/rooms.js` |
| `images` | artifact visual* | per round, at most one image per member: `{id, memberId, memberName, file, caption, mime}` | `server/rooms.js`, `public/app.js` (gallery) |
| `composite_image` | artifact visual | per round: `{status: idle/composing/ready/error, file (SVG), title, description, error}` | `server/compose.js` |
| `stories` | artifact audio* | per round: `{id, memberId, memberName, file, mime, durationSec, createdAt}` | `server/rooms.js`, `public/app.js` (recorder) |

## Transformations
| Step | Actor/op | Implementation | File |
| --- | --- | --- | --- |
| join room (start state `room_1`) | human | create / join by 6-letter code with a display name | `public/app.js`, `server/index.js` |
| `[human select]` | human select | pick a personal image from device (file picker / drag-drop), optional one-line caption, upload | `public/app.js` `selectImage()`, `POST /api/rooms/:id/images` |
| `[model compose]~` | model compose (generative) | `composeImages()` builds one prompt from the round's images (+captions), the CLI model reads the image files and returns an SVG scene that places/blends the members' photos with added artwork; validated & sanitised; loading state, regenerate | `server/compose.js`, `server/model.js` |
| `[human generate]` | human generate | record spoken stories with the browser microphone (MediaRecorder), upload, list & play back for everyone | `public/app.js` `recordStory()`, `POST /api/rooms/:id/stories` |
| new round | (process description) | "Begin another round" button creates round n+1; earlier rounds stay viewable in a history strip | `public/app.js`, `POST /api/rooms/:id/rounds` |

## Open choices and defaults taken
- **Image-to-image model**: none available; Claude cannot output pixels. Default: Claude reads the uploaded photos and writes an SVG composition that embeds them (placeholders `img:N` replaced server-side by data URIs) with masks, frames, gradients and drawn connecting motifs. Provider is swappable in `callModel` / `composeImages`.
- **Compose trigger**: any member presses "Combine our images" once ≥ 2 images are in the round; "Recompose" regenerates.
- **Persistence**: JSON files on disk. **Auth**: none, room code only. **Layout**: single page, three stacked sections (Images → Composite → Stories) with round history.
