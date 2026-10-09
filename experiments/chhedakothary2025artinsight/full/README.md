# System X — children's artwork, described

![Screenshot of the rebuilt app](screenshot.webp)

An accessible, mobile-first web app. A family member photographs a child's artwork; a multimodal model writes a title, a descriptive account, a creative account, and three discussion questions. The family can switch between the two accounts, record the child explaining the artwork, and regenerate the accounts and questions with the child's own context.

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in.

```bash
npm start            # http://localhost:3000 (real model via the claude CLI)
npm run start:stub   # canned model output, no CLI needed
npm test             # node --test, uses the stub provider
npm run check        # syntax check of all sources
```

Microphone recording and speech recognition need a secure context: use `http://localhost` on the same machine, or serve over HTTPS (e.g. a tunnel) to use it from a phone. Speech recognition uses the browser's Web Speech API (Chrome, Edge, Safari).

Environment: `PORT`, `DATA_DIR` (default `data/artworks`), `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `MODEL_PROVIDER=stub`.

## Design → code

The design is in [`design.json`](design.json); the implementation plan is in [`PLAN.md`](PLAN.md).

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Generate artwork descriptions | photo capture (`artwork_photo_1`) | `public/index.html` `#camera-input`, `public/app.js` `onPhotoChosen()` |
| 1 | `[model generate]~` | `server/operations.js` `generateArtworkDescriptions()`, prompt `ARTWORK_PROMPT` in `server/prompts.js`, validation `server/validate.js` |
| 2 Switch description style | `[human_1 select]` → `description_style_1` | `public/app.js` `setDescriptionStyle()` (client only, no request) |
| 3 Record artwork explanation | `[human_1 specify]` → `recording_request_1` | `public/app.js` `toggleRecording()` |
| 3 | `[human_2 generate]` → `audio_recording_1` | `public/recorder.js` `startRecording()` |
| 3 | `[tool translate]` → `transcript_1` | `public/transcribe.js` `startTranscription()`; saved by `POST /api/artworks/:id/recording` |
| 4 Update with child context | `[human_1 select]` → `use_recording_1` | `public/app.js` `useRecording()` |
| 4 | `[model modify]~` → `*_description_2`, `questions_2` | `server/operations.js` `updateWithChildContext()`, `buildUpdatePrompt()` |
| loop 4 → 1 | describe again from `artwork_photo_1` | "Describe again from photo" → `POST /api/artworks/:id/generate` |
| loop 4 → 3 | record again | "Record again" button |

All model calls go through `callModel()` in `server/model.js` (the provider boundary).
