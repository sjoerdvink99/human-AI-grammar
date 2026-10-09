# NOTES: decisions the design did not determine

## Stack and libraries
- **App structure**: one package. Express server (TypeScript run with `tsx`), plus a React 18 + Vite client. Hash routing (`#/`, `#/p/:id`), no router library. React state only, no state library.
- **Persistence**: JSON file per project (`data/projects/<id>/state.json`) next to the video, frames, panels and thumbnail. No database. Writes for each project are serialized with an in-process lock. Projects that were still processing when the server restarted are marked as errors so they can be retried.
- **Progress**: the client polls every 1.5 s. Streaming was not used.
- **Validation**: `zod` checks every model output. The CLI also gets a JSON Schema through `--json-schema`. A failed call or failed validation is retried once.
- **Video processing**: `ffmpeg-static`, because no system ffmpeg was installed. Duration is parsed from `ffmpeg -i` stderr.

## Models
- **model_2 / model_3 / model_5**: Claude Code CLI, model alias `sonnet` (`LLM_MODEL`). All go through `server/models/llm.ts › callModel()`. Images are passed as file paths, and the model reads them with the CLI's `Read` tool (`--tools Read --add-dir <project dir>`). All other tools are turned off.
- **model_1 (speech recognition)**: the instruction said to implement every model step with the Claude CLI, but Claude cannot take audio input. I used local Whisper (`Xenova/whisper-tiny`, multilingual, through `@huggingface/transformers`) with 30 s chunks and timestamps. If it fails, the step shows "skipped" and the pipeline continues with an empty transcript.
- **model_4 (embedding)**: same deviation, since Claude has no embedding output. I used local `Xenova/all-MiniLM-L6-v2`, mean pooled and normalized. If it cannot load, the fallback is a deterministic hashed bag-of-words vector, and the step detail names which backend was used.
- **"model_5 = language model"** is one configuration with a separate prompt per operation (4 prompts).

## Data formats and parameters
- Frames: 1 frame every `max(2 s, duration/24)`, at most 24 frames, scaled to 480 px wide.
- Panels: 4 consecutive frames tiled 2×2 (ffmpeg `xstack`). The dialogue is every transcript segment that overlaps the panel's time window.
- Captions: one model_2 call per panel, run in parallel (up to 4 concurrent CLI processes).
- The keyword embedding is the embedding of the keywords joined with ", ". Persona embeddings come from each persona's description.
- Top K = 8 personas, chosen by highest cosine similarity with no diversity term.
- Persona pool: 30 personas I wrote myself (`server/personas.json`), each with a handle and a one-sentence description. The pool is not editable in the UI.
- Thread selection (tool_3 select): the 3 longest primary comments. Each gets 1–2 repliers drawn at random (seeded PRNG) from the other selected personas, never the original commenter.
- Primary comments are generated in one batched call. Validation requires exactly one comment per selected persona. Thread replies are also one batched call, and every (parentId, personaId) pair must match the plan.
- Comment graph: a two-level tree (top-level comment plus a flat reply list), in the style of common video platforms. Nodes store author handle, persona description, creator flag, custom-persona flag and timestamp. `commentsVersion` counts graph versions. Earlier versions are not kept, because no step compares them.
- video_metadata fields: title (required), description, tags (comma-separated), category (fixed list), channel name (shown on the creator's replies), and duration (measured). The thumbnail is optional. If none is uploaded, a frame at 0.5 s is used.

## Prompts
- Prompts are in `server/models/prompts.ts`. Each one is built only from the representations in the state that comes before its step in the design. For example, the comment prompts get the summary, keywords, metadata and thumbnail, but not the captions or transcript.
- All commenter prompts share one style rule: casual, specific, grounded in concrete details of the video, 1–4 sentences, never mentions being an AI.
- The process 2 reply prompt includes the whole thread, so the persona stays consistent. It allows the persona to change its mind but tells it not to become sycophantic.
- The process 3 prompt lists existing comments so the new comment doesn't repeat them. The creator can give an optional handle. Otherwise the handle is `viewer_NN`.

## Interaction and layout
- Home page: an upload form with a drag-and-drop video zone, plus a list of earlier videos with thumbnails and delete.
- Project page in the layout of a video-platform watch page. The left column has the player, title, channel row with an "Unpublished preview" badge, and description box. Below that is a collapsible panel titled "How the audience was simulated": summary, keyword chips, selected personas with relevance bars, and panels with their dialogue and captions. Then comes the comment section. The right column (sticky) holds the persona crafter.
- While process 1 runs, a 12-row step list shows actor type (AI or tool), status and details.
- Process 2: "Reply" appears on every viewer comment, including generated replies, so the loop can continue. The selected comment is highlighted and an inline reply box opens (Ctrl/Cmd+Enter sends). The creator's reply shows right away, followed by a "@persona is writing a reply…" placeholder. On error, the draft is restored.
- Process 3: a textarea with example persona chips and an optional handle. The new comment appears at the top with a "your persona" badge. Crafted personas are listed and can be reused.
- Persona descriptions appear in a hover popover (ⓘ) next to each commenter.
- Re-simulate: a dialog to edit title, description, tags and thumbnail. It reuses frames, transcript, panels and captions (the video hasn't changed), reruns from model_3 onward, and replaces the comment section.
- Styling: plain CSS with a light, neutral video-platform look and colored initial avatars.

## Verification performed
- `npm run typecheck`, `npm test` (3 unit tests for tool_2 and tool_3) and `npm run build` all pass.
- End to end with a 20 s synthetic video with speech made by macOS `say`. All 12 steps of process 1 completed, using real Whisper and real MiniLM. Process 2 produced an in-character reply that was added to the thread. Process 3 produced a comment that was added at the top. Re-simulation reused the media steps. I also checked the UI in a headless browser screenshot.

## Did the design remind me of a published system?
Yes. The design (simulated YouTube-style comments for unpublished videos, from audiovisual content and retrieved audience personas, with creator replies and custom personas) strongly reminded me of **CommentSim / "Simulated audience comments for video creators"**. That is a CHI/UIST-style research prototype from about 2024–2025 that gives creators pre-publication feedback through LLM-simulated viewer comments. I don't remember its exact name or authors reliably, so treat the identification as uncertain. Choices that came from this general knowledge, or from familiarity with YouTube, rather than from the design:
- The YouTube-like watch-page layout and comment styling: avatars, @handles, "Reply" links, two-level threads.
- Using the thumbnail and title as cues in commenter prompts (the "packaging" / click-through critiques), and the re-simulate dialog for testing different titles and thumbnails.
- Tiling frames into 2×2 grid panels. The design only says "panels of frames paired with speech". The tiled-grid layout is my assumption based on similar video-LLM pipelines.

Everything else (K=8, 3 threads, the persona pool contents, prompt wording, fallbacks) is my own choice and does not come from any specific system.
