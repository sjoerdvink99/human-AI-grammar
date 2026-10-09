# Preview Audience (System X)

![Screenshot of the rebuilt app](screenshot.webp)

Upload an unpublished video and get a simulated comment section written by audience personas.
Reply to commenters and they answer back, or describe your own persona to hear from a specific kind of viewer.

Built from `design.json` (Human-AI grammar design "System X"). See `PLAN.md` for the plan and `NOTES.md` for decisions the design left open.

## Run

```bash
npm install
npm run dev          # server on :3001, client on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Requirements: Node 20+ and the Claude Code CLI (`claude`) installed and logged in. The first run downloads two small ONNX models (Whisper tiny, MiniLM) into `.cache/transformers`. `ffmpeg` comes bundled through `ffmpeg-static`.

Environment variables: `LLM_MODEL` (default `sonnet`), `LLM_CONCURRENCY` (4), `LLM_TIMEOUT_MS`, `ASR_MODEL`, `EMBED_MODEL`, `TOP_K_PERSONAS` (8), `MAX_FRAMES` (24), `PORT`, `DATA_DIR`.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## How the design maps to code

Model provider boundary: `server/models/llm.ts › callModel()` runs `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. Every language and vision-language step goes through this one function.

### Process 1: Automatic Comment Simulation (`server/pipeline.ts › runSimulation`)

| Step | Code |
|---|---|
| `[tool_1 decompose]` video → frames* + audio | `server/tools/video.ts › decomposeVideo` |
| `[model_1 translate]` audio → transcript | `server/models/asr.ts › transcribe` (local Whisper) |
| `[tool_1 compose]` frames* + transcript → panel_dialogues* | `server/tools/video.ts › composePanels` |
| `[model_2 generate]~` panel_dialogues* → captions* | `server/models/prompts.ts › captionPanel` |
| `[model_3 generate]~` → summary + keywords* | `prompts.ts › summarizeVideo` |
| `[model_4 translate]` → keyword_embedding + persona_embeddings* | `server/models/embed.ts › embed` (local MiniLM) |
| `[tool_2 match]` → persona_scores* | `server/tools/retrieval.ts › scorePersonas` |
| `[tool_2 select]` → selected_personas* | `retrieval.ts › selectPersonas` |
| `[model_5 generate]~` → primary_comments* | `prompts.ts › generatePrimaryComments` |
| `[tool_3 select]` → selected_primary_comments* + thread_personas* | `server/tools/threads.ts › selectThreads` |
| `[model_5 generate]~` → thread_comments* | `prompts.ts › generateThreadComments` |
| `[tool_3 compose]` → comments | `threads.ts › composeCommentTree` |

Starts from `POST /api/projects` (upload form `client/src/components/Home.tsx`). Progress is shown in `PipelineProgress.tsx`. Re-simulating from an existing project (`POST /api/projects/:id/resimulate`, `ResimulateDialog.tsx`) implements "process 1 continues from process 2 through video_metadata, thumbnail".

### Process 2: Thread Expansion (`POST /api/projects/:id/reply`)

| Step | Code |
|---|---|
| `[human select]` selected_comment | "Reply" on a comment, `client/src/components/CommentSection.tsx` |
| `[human specify]` user_reply | reply textarea, same file |
| `[model_5 generate]~` generated_reply | `prompts.ts › generatePersonaReply` |
| `[tool_3 compose]` → comments (loop) | `threads.ts › appendExchange` |

### Process 3: Persona Crafting (`POST /api/projects/:id/persona-comment`)

| Step | Code |
|---|---|
| `[human specify]` custom_persona | `client/src/components/PersonaCrafter.tsx` |
| `[model_5 generate]~` persona_comment | `prompts.ts › generatePersonaComment` |
| `[tool_3 compose]` → comments_2 | `threads.ts › addTopLevelComment` |
