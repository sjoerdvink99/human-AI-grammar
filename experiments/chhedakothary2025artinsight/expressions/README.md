# System X: artwork description studio

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Upload a photo of an artwork and an instruction. A model
writes a title, a descriptive and a creative description, and questions about the work. You pick a
description style. You can ask someone, such as the artist, to record an audio comment, which is
transcribed locally. You can then have the model revise the descriptions with the transcript.

## Run

```bash
npm install
npm run dev        # API on :3001 and Vite on http://localhost:5173
# or
npm start          # builds, then serves everything on http://localhost:3001
npm run typecheck && npm test
```

Requirements: Node 20+ and the `claude` CLI on `PATH`, logged in (set `CLAUDE_BIN` to override).
On first start, the Whisper model (`Xenova/whisper-tiny.en`, about 40 MB) downloads from Hugging
Face into `node_modules/@xenova/transformers/.cache`. Data is stored in `data/`.

## Design → code

| Process | Step | Implementation |
|---|---|---|
| 1 | inputs `artwork_photo_1` + `artwork_prompt_1` | `web/src/components/Home.tsx` (upload form), `POST /api/artworks` in `server/index.ts` |
| 1 | `[model generate]~` → `title_1`, `descriptive_description_1`, `creative_description_1`, `questions_1*` | `generateDescriptions()` in `server/steps.ts` → `callModel()` in `server/model.ts`; validated by `validateGenerate()` in `server/validate.ts`; "Generate again" in `Workspace.tsx` |
| 2 | `[human_1 select]` → `description_style_1` | `web/src/components/StyleSelector.tsx`, `PUT /api/artworks/:id/description-style` |
| 3 | `[human_1 specify]` → `recording_request_1` | `web/src/components/RecordingRequestForm.tsx`, `PUT /api/artworks/:id/recording-request` |
| 3 | `[human_2 generate]` → `audio_recording_1` | `web/src/components/RecorderPage.tsx` (`#/record/:id`), `POST /api/artworks/:id/audio-recording` |
| 3 | `[tool translate]` → `transcript_1` | `transcribe()` in `server/transcribe.ts` (local Whisper) |
| 4 | `[human_1 select]` → `use_recording_1` | `web/src/components/UseRecordingPanel.tsx`, `PUT /api/artworks/:id/use-recording` |
| 4 | `[model modify]~` → `descriptive_description_2`, `creative_description_2`, `questions_2*` | `reviseWithTranscript()` in `server/steps.ts`; validated by `validateModify()` |

Representation types are in `shared/types.ts`. Versions `_1` and `_2` are kept in `Artwork.versions`,
and the workspace has a version switcher plus "before the revision" panels for comparison.

The single model seam is `callModel()` in `server/model.ts`. It runs
`claude -p … --output-format json` with `CLAUDECODE` removed from the environment and allows only
the `Read` tool, which the CLI uses to view the image. To swap providers, replace that function.
