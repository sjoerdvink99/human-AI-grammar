# PLAN — System X (simulated audience comments for a video)

The design (`design.json`) has three processes and no goal, descriptions, representations, references or images.
Read from the expressions: a creator uploads a video with metadata and a thumbnail. A pipeline "watches" it,
picks personas from a library whose interests match the video, and generates a threaded comment section.
The creator can then reply to comments (process 2) and add comments from custom personas (process 3).

Plan approved by default (controlled experiment — no confirmation round).

## Stack (repository was empty)

- Backend: Node 20 + Express + TypeScript (run with `tsx`), `multer` for upload, `zod` for validation.
- Frontend: React 18 + Vite + TypeScript, plain CSS.
- Tools: `ffmpeg-static` (bundled ffmpeg binary) for decomposition. `@huggingface/transformers` runs Whisper (model_1)
  and MiniLM sentence embeddings (model_4) locally.
- Generative models (model_2, model_3, model_5): the local Claude Code CLI (`claude -p --output-format json --json-schema`,
  with `CLAUDECODE` removed from env), behind one function `callModel()` in `server/model.ts`.
- Persistence: one JSON file per project in `data/projects/<id>/project.json`, with media files next to it.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| video | file path + URL (multimodal) | uploaded video file | `server/types.ts` `Project.video` |
| video_metadata | record `VideoMetadata` | title, description, tags[], channel, category, duration (s) | `server/types.ts` |
| thumbnail | image path (visual) | uploaded image, or the middle frame by default | `Project.thumbnail` |
| personas | `Persona[]` (language*) | id, name, description text (interests, style). Seeded library of 40, editable | `server/personas.ts`, `data/personas.json` |
| frames | `Frame[]` (visual*) | jpg path + timestamp, sampled evenly (max 12) | `server/tools.ts` |
| audio | wav path | 16 kHz mono PCM | `server/tools.ts` |
| transcript | record `Transcript` | text, segments[{start,end,text}] | `server/types.ts` |
| panel_dialogues | `Panel[]` (multimodal*) | frame + transcript text in that frame's time window | `server/tools.ts` |
| captions | `string[]` (language*) | one caption per panel | pipeline |
| summary | string | 3–5 sentence summary | pipeline |
| keywords | string[] | 5–12 topic keywords | pipeline |
| keyword_embedding | number[] (384) | mean of normalized keyword embeddings | `server/embed.ts` |
| persona_embeddings | number[][] | one vector per persona | `server/embed.ts` |
| persona_scores | `{personaId, score}[]` | cosine similarity, shown as bars | `server/tools.ts` |
| selected_personas | `Persona[]` | top-K (default 8) by score | `server/tools.ts` |
| primary_comments | `Comment[]` | one top-level comment per selected persona | pipeline |
| selected_primary_comments + thread_personas | ids | comments chosen to receive replies + the personas who reply | `server/tools.ts` |
| thread_comments | `Comment[]` | replies with parentId | pipeline |
| comments | graph: `Comment[]` with parentId (tree) | full comment section, rendered as a thread tree | `server/tools.ts` `composeComments` |
| selected_comment | comment id | the comment the user clicked "Reply" on | `client/src/CommentTree.tsx` |
| user_reply | string | creator's reply text | client |
| generated_reply | Comment | persona response to the creator's reply | pipeline |
| custom_persona | string | free-text persona description | client |
| persona_comment | Comment | new top-level comment by the custom persona | pipeline |

## Transformations

| # | Actor op | Function | File |
| --- | --- | --- | --- |
| P1.1 | tool_1 decompose | `decomposeVideo` (ffmpeg frames + wav) | `server/tools.ts` |
| P1.2 | model_1 translate | `transcribe` (Whisper base, timestamps) | `server/asr.ts` |
| P1.3 | tool_1 compose | `composePanels` | `server/tools.ts` |
| P1.4 | model_2 generate~ | `generateCaptions` (Claude, reads frame images) | `server/pipeline.ts` |
| P1.5 | model_3 generate~ | `generateSummary` → summary + keywords | `server/pipeline.ts` |
| P1.6 | model_4 translate | `embedTexts` | `server/embed.ts` |
| P1.7 | tool_2 match | `matchPersonas` (cosine) | `server/tools.ts` |
| P1.8 | tool_2 select | `selectPersonas` (top-K) | `server/tools.ts` |
| P1.9 | model_5 generate~ | `generatePrimaryComments` | `server/pipeline.ts` |
| P1.10 | tool_3 select | `selectThreads` (deterministic seeded choice) | `server/tools.ts` |
| P1.11 | model_5 generate~ | `generateThreadComments` | `server/pipeline.ts` |
| P1.12 | tool_3 compose | `composeComments` | `server/tools.ts` |
| P2.1 | human select | Reply button on a comment | `client/src/CommentTree.tsx` |
| P2.2 | human specify | reply text box | `client/src/CommentTree.tsx` |
| P2.3 | model_5 generate~ | `generatePersonaReply` | `server/pipeline.ts` |
| P2.4 | tool_3 compose | `addReply` → loops back to comments | `server/tools.ts` |
| P3.1 | human specify | "Add a custom viewer" form | `client/src/CustomPersona.tsx` |
| P3.2 | model_5 generate~ | `generateCustomPersonaComment` | `server/pipeline.ts` |
| P3.3 | tool_3 compose | `addTopLevel` → comments_2 | `server/tools.ts` |

model_5 is a single "commenter" role with one system prompt, reused by every comment step (P1.9, P1.11, P2.3, P3.2).

## Open choices and defaults taken

- Provider: Claude Code CLI (required), swappable in `callModel`. Whisper and MiniLM run locally because the CLI cannot take audio or produce embeddings.
- Persistence: JSON files on disk. Each "Run simulation" keeps earlier runs, so a creator can edit the metadata/thumbnail and re-run (process 1 continuing from process 2).
- Layout: a video-site-style page. Left: player, title, metadata, summary. Right: comment section. A collapsible "Pipeline" inspector shows every intermediate representation.
- Progress: the server runs the pipeline as a background job; the client polls stage status.
