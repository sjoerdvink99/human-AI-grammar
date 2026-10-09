# System X — preview your comment section

![Screenshot of the rebuilt app](screenshot.webp)

Upload a video with its title, description and thumbnail. System X "watches" it (frames, speech, captions, summary),
picks viewer personas from a library whose interests match the video, and writes the threaded comment section they would leave.
You can then reply to any comment and get a reply in character (process 2), or describe a viewer and get their comment (process 3).
To compare rounds, edit the details and simulate again. Earlier rounds are kept.

## Run

```bash
npm install
npm start          # builds the client and serves everything on http://localhost:3001
# or, for development with hot reload:
npm run dev        # API on :3001, UI on http://localhost:5173
npm test           # unit tests of the deterministic tool steps
npm run typecheck
```

Requirements: Node 20+ and the `claude` CLI, logged in. Every generative step calls `claude -p --output-format json --json-schema …`
with `CLAUDECODE` removed from the environment. The provider lives in one function, `callModel` in `server/model.ts`.
On first use, Whisper (`Xenova/whisper-base`) and MiniLM (`Xenova/all-MiniLM-L6-v2`) download from Hugging Face and run locally.
ffmpeg comes from the `ffmpeg-static` npm package.

Environment variables: `PORT`, `CLAUDE_BIN`, `CLAUDE_MODEL`, `ASR_MODEL`, `EMBED_MODEL`.

Data lives in `data/personas.json` (persona library) and `data/projects/<id>/` (video, thumbnails, frames, audio, `project.json`).

## Design → code

The design is in `design.json`. The plan is in `PLAN.md`. Undetermined choices are recorded in `NOTES.md`.

### Process 1 — simulate the comment section (`server/pipeline.ts` `executeRun`)

| Step | Transformation | Code |
| --- | --- | --- |
| video + video_metadata + thumbnail + personas | upload form, persona library | `client/src/NewProject.tsx`, `client/src/MetadataForm.tsx`, `server/personas.ts` |
| 1 | `[tool_1 decompose]` → frames*, audio | `decomposeVideo` in `server/tools.ts` |
| 2 | `[model_1 translate]` → transcript | `transcribe` in `server/asr.ts` |
| 3 | `[tool_1 compose]` → panel_dialogues* | `composePanels` in `server/tools.ts` |
| 4 | `[model_2 generate]~` → captions* | `generateCaptions` in `server/pipeline.ts` |
| 5 | `[model_3 generate]~` → summary, keywords* | `generateSummary` in `server/pipeline.ts` |
| 6 | `[model_4 translate]` → keyword_embedding, persona_embeddings* | `embedTexts`, `meanVector` in `server/embed.ts` |
| 7 | `[tool_2 match]` → persona_scores* | `matchPersonas` in `server/tools.ts` |
| 8 | `[tool_2 select]` → selected_personas* | `selectPersonas` in `server/tools.ts` |
| 9 | `[model_5 generate]~` → primary_comments* | `generatePrimaryComments` in `server/pipeline.ts` |
| 10 | `[tool_3 select]` → selected_primary_comments*, thread_personas* | `selectThreads` in `server/tools.ts` |
| 11 | `[model_5 generate]~` → thread_comments* | `generateThreadComments` in `server/pipeline.ts` |
| 12 | `[tool_3 compose]` → comments (graph) | `composeComments` in `server/tools.ts` |

The intermediate representations (panels, captions, transcript, persona scores, threads) are shown under
"How the viewers were simulated" (`client/src/PipelineInspector.tsx`).

### Process 2 — reply to a comment (loops back to `comments`)

| Step | Transformation | Code |
| --- | --- | --- |
| 1 | `[human select]` → selected_comment | "Reply" button, `CommentItem` in `client/src/CommentTree.tsx` |
| 2 | `[human specify]` → user_reply | reply text box, same component |
| 3 | `[model_5 generate]~` → generated_reply | `replyToComment` in `server/pipeline.ts` |
| 4 | `[tool_3 compose]` → comments | `addReply` in `server/tools.ts` |

### Process 3 — comment from a custom persona

| Step | Transformation | Code |
| --- | --- | --- |
| 1 | `[human specify]` → custom_persona | `client/src/CustomPersona.tsx` |
| 2 | `[model_5 generate]~` → persona_comment | `customPersonaComment` in `server/pipeline.ts` |
| 3 | `[tool_3 compose]` → comments_2 | `addTopLevel` in `server/tools.ts` |

The design has process 1 continue from process 2 through `video_metadata` and `thumbnail`. In the app this is
"Edit details & simulate again" (`Rerun` in `client/src/ProjectView.tsx`, `POST /api/projects/:id/runs`).
