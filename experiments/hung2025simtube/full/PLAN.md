# PLAN — System X (simulated audience comments for unpublished videos)

Design: `design.json` (3 processes, no references, no images).

## Stack (repository was empty)

- **Server**: Node 20 + Express, TypeScript run with `tsx`. `server/`
- **Client**: React 18 + Vite + TypeScript. `client/`
- **Video tools**: `ffmpeg-static` (bundled ffmpeg binary; no system ffmpeg is installed).
- **Models**
  - model_1 (speech recognition): Whisper (`Xenova/whisper-tiny.en`, ONNX) via `@huggingface/transformers`, run locally in Node. Claude cannot transcribe audio.
  - model_2 (vision-language), model_3 (language), model_5 (language): Claude Code CLI (`claude -p --output-format json --json-schema …`, `CLAUDECODE` removed from env), all behind `server/llm.ts › callModel()`.
  - model_4 (embedding): `Xenova/all-MiniLM-L6-v2` via `@huggingface/transformers`, locally. Behind `server/embed.ts › embed()`.
  - Fallbacks: if Whisper cannot load/run → empty transcript (the pipeline continues on visuals + metadata, status shows a warning). If the embedding model cannot load → hashed bag-of-words vectors.
- **Persistence**: one folder per project under `data/projects/<id>/` (video, frames, panels, `state.json`).
- **Progress**: client polls `GET /api/projects/:id` every 1.5 s; each pipeline step writes its status.

## Representations

| id | type | contents | file |
|---|---|---|---|
| video | file `video.<ext>` | uploaded video | server/pipeline.ts |
| video_metadata | `VideoMetadata {title, description, tags[], category, durationSec}` | form input | shared/types.ts |
| thumbnail | file `thumbnail.jpg` | uploaded image (fallback: first sampled frame) | server/pipeline.ts |
| personas | `Persona[] {id,name,description}` | predefined pool `server/personas.json` (30) | server/personas.json |
| frames | `Frame[] {index,timeSec,file}` | 1 frame / N s, max 32 | server/tools/video.ts |
| audio | 16 kHz mono f32 PCM | ffmpeg output | server/tools/video.ts |
| transcript | `TranscriptSegment[] {start,end,text}` | Whisper chunks | server/models/asr.ts |
| panel_dialogues | `Panel[] {index,start,end,imageFile,frameIndices,dialogue}` | 2×2 tiled frames + speech in window | server/tools/video.ts |
| captions | `string[]` (one per panel) | model_2 | server/models/prompts.ts |
| summary | string | model_3 | " |
| keywords | string[] (5–12) | model_3 | " |
| keyword_embedding / persona_embeddings | number[] | model_4 | server/models/embed.ts |
| persona_scores | `{personaId, score}[]` | cosine | server/tools/retrieval.ts |
| selected_personas | Persona[] top K=8 | tool_2 select | " |
| primary_comments | `{personaId,text}[]` one per selected persona | model_5 | server/models/prompts.ts |
| selected_primary_comments / thread_personas | `{commentId, personaIds[]}[]` | tool_3 select | server/tools/threads.ts |
| thread_comments | `{parentId,personaId,text}[]` | model_5 | prompts.ts |
| comments | `CommentNode` tree `{id,author,personaId?,persona?,isCreator,text,createdAt,replies[]}` | tool_3 compose; versioned counter `commentsVersion` | shared/types.ts |
| selected_comment | comment id (UI state) | human select | client CommentSection |
| user_reply | text field | human specify | client |
| generated_reply | string | model_5 | prompts.ts |
| custom_persona | text field | human specify | client PersonaCrafter |
| persona_comment | string | model_5 | prompts.ts |

## Transformations

| process | step | function | file |
|---|---|---|---|
| 1 | tool_1 decompose | `decomposeVideo()` | server/tools/video.ts |
| 1 | model_1 translate | `transcribe()` | server/models/asr.ts |
| 1 | tool_1 compose | `composePanels()` | server/tools/video.ts |
| 1 | model_2 generate~ | `captionPanels()` | server/models/prompts.ts |
| 1 | model_3 generate~ | `summarizeVideo()` | " |
| 1 | model_4 translate | `embed()` | server/models/embed.ts |
| 1 | tool_2 match | `scorePersonas()` | server/tools/retrieval.ts |
| 1 | tool_2 select | `selectPersonas()` | " |
| 1 | model_5 generate~ | `generatePrimaryComments()` | prompts.ts |
| 1 | tool_3 select | `selectThreads()` | server/tools/threads.ts |
| 1 | model_5 generate~ | `generateThreadComments()` | prompts.ts |
| 1 | tool_3 compose | `composeCommentTree()` | threads.ts |
| 2 | human select | Reply button on any comment | client/src/components/CommentSection.tsx |
| 2 | human specify | reply textbox | " |
| 2 | model_5 generate~ | `generatePersonaReply()` | prompts.ts |
| 2 | tool_3 compose | `appendExchange()` | threads.ts |
| 3 | human specify | persona textbox | client/src/components/PersonaCrafter.tsx |
| 3 | model_5 generate~ | `generatePersonaComment()` | prompts.ts |
| 3 | tool_3 compose | `addTopLevelComment()` | threads.ts |

Connection "process 1 continues from process 2 through video_metadata_1, thumbnail_1": a **Re-simulate comments** button reruns process 1 on the same stored video, metadata and thumbnail.

## Open choices (defaults taken)

- Layout: video-platform-style watch page — player + title/description + summary on the left, comment section below; persona crafting panel on the right.
- Upload page with drag-and-drop video, title, description, tags, category, optional thumbnail.
- Pipeline progress page listing the 12 steps with status.
- K=8 personas, 3 threads with 1–2 replies each.
- Model: Claude `sonnet` alias (env `LLM_MODEL` overrides).
