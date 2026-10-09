# NOTES — decisions the design did not determine

The design has three process expressions and nothing else: no goal, descriptions, representation descriptions,
references or images. Everything below was chosen by me.

## Interpretation

- **What the system is for.** From the identifiers (video, metadata, thumbnail, personas, primary/thread comments, user reply,
  custom persona) I read it as a tool for video creators: simulate the comment section of an unpublished video,
  then talk with the simulated commenters.
- **Who the human is.** The video creator. Their reply is shown with a creator badge under their channel name.
- **personas_1.** A library of 40 hand-written persona descriptions (handle + one-paragraph profile: interests, background,
  commenting style), editable on the "Persona library" page and stored in `data/personas.json`.
- **Process 1 ⟵ process 2 connection (through video_metadata, thumbnail).** Read as "edit the details and simulate again".
  Each round is stored as a `Run`, earlier rounds stay selectable, and the metadata and thumbnail of each round are snapshotted.
- **Process 2 loop.** One reply exchange per round. The loop repeats whenever the creator replies again, with no limit.
- **Who answers the creator in process 2.** The author of the selected comment. If the creator selects their own comment,
  the persona who started the thread answers.
- **user_reply in the graph.** The expression drops `selected_comment` and `user_reply` before `[tool_3 compose]`. I still add the
  creator's reply to the comment tree, because a generated reply without the message it answers would make no sense.
- **comments_1 → comments_2 (process 3).** The custom persona's comment is added at the top of the section and labeled
  "custom viewer". The custom persona joins that run's persona snapshot, so it can later answer replies (process 2).
- **Thread shape.** Two levels, as on common video platforms: top-level comments, each with a flat list of replies.
  Replies address people with "@name".

## Pipeline parameters and deterministic tool behavior

- tool_1 decompose: about 1 frame per 5 s, evenly spaced, at most 12 (configurable 1–24), scaled to 640 px wide JPEG. Audio is 16 kHz mono WAV.
  ffmpeg comes from `ffmpeg-static` because no system ffmpeg was installed. The duration is parsed from ffmpeg's banner (no ffprobe).
- tool_1 compose: each panel is a frame plus every transcript segment that overlaps the frame's window (midpoint to midpoint).
- tool_2 match: cosine similarity between the mean of the normalized keyword embeddings and each persona-description embedding.
- tool_2 select: top-K by score (default 8, configurable).
- tool_3 select: the N highest-"liked" primary comments get threads (default 3). For each, 1 to `repliesPerThread` (default 3) other
  selected personas reply, chosen by a PRNG seeded with the run id, so the choice is deterministic per run.
- Like counts are not in the design. I derive them deterministically from the persona's match score times seeded noise,
  so better-matching viewers get more likes and the "Top" sort is meaningful.

## Models

- Provider: Claude Code CLI behind `callModel()` (`server/model.ts`): `claude -p --output-format json --json-schema <schema>
  --append-system-prompt <system>`, with the prompt on stdin and `CLAUDECODE` deleted from env. The CLI default model is used
  unless `CLAUDE_MODEL` is set. Outputs are taken from `structured_output` (with fallback to parsing JSON from `result`),
  validated with zod, and retried once on failure. 4-minute timeout.
- Images: the CLI has no image argument, so image paths go in the prompt, with `--tools Read --allowedTools Read --add-dir <dir>`
  so the model opens them. Calls without images run with `--tools ""`.
- model_1 (audio → transcript): the CLI cannot take audio, so I used local Whisper base via `@huggingface/transformers`, with timestamps.
- model_4 (text → vectors): the CLI cannot produce embeddings, so I used local `all-MiniLM-L6-v2`.
- model_2 captions: panels are sent in batches of 6 in parallel. Each batch is one call with the frame images and dialogue,
  and returns one caption of 1–2 sentences per panel.
- model_3: input is the metadata, the time-stamped captions, the full transcript and the thumbnail image. Output is a 3–5 sentence summary
  and 5–12 keywords, lower-cased and de-duplicated.
- model_5 is one "commenter" role with one shared system prompt (realistic viewer, match the persona's voice, refer to concrete
  content, vary length and sentiment, include critique, never reveal being AI). It is used for:
  - primary comments: one batched call, one comment per selected persona. Comments from personas that were not selected and duplicates are discarded.
  - thread replies: one batched call, with each thread's repliers in order. Replies whose personas were not assigned to that thread are discarded.
  - reply to the creator: the thread so far plus the creator's message, from the responding persona.
  - custom persona comment: the model also invents a username for the described viewer.
  Video context (metadata, summary, keywords) goes into every model_5 call. The thumbnail image is attached for primary and
  custom-persona comments only, to keep reply latency low.
- Generative outputs (`~`): staged progress list with spinners while process 1 runs (client polls every 1.5 s). The reply box shows
  "@name is typing…". Errors appear inline. Regeneration is "simulate again". There is no separate accept/reject review step,
  because no human step follows those outputs in the design.

## Stack, data, UI

- Libraries: Express 5, multer, zod, React 19, Vite 6, TypeScript, tsx, `ffmpeg-static`, `wavefile`, `@huggingface/transformers`.
- Persistence: JSON file per project (`data/projects/<id>/project.json`) with media files beside it, plus an in-memory cache.
  A run interrupted by a server restart is marked as failed on load.
- Comments graph format: a flat list of `Comment` nodes with `parentId` (null = top level).
- Layout: video-platform watch page. Left sidebar lists your videos. The main column has the player, title, channel row,
  description box with tags and thumbnail, AI summary with keyword chips, a selector for simulation rounds, and a collapsible
  "How the viewers were simulated" inspector (stage timings, frame/dialogue/caption panels, transcript, persona-score bars with
  the selected personas highlighted, thread assignments). The right column holds the comment section (Top/Newest sort,
  collapsible reply threads, a "who is this?" persona peek, inline reply box) and an "Invite a specific viewer" card with example prompts.
- Styling: plain CSS, light theme, red brand accent, persona avatars colored by a hash of the handle.
- Hash routing (`#new`, `#p/<id>`, `#personas`). Simulation settings live under a collapsible "Simulation settings" section.
- Input validation: a title is required, the video must be `video/*`, the thumbnail must be `image/*`, settings are clamped,
  a reply needs text, and a custom persona needs at least 10 characters. Only one run per project at a time.

## Did the design remind me of a published system?

Yes. Video → frames + transcript → captions → summary/keywords → persona matching by embedding similarity → persona comments
→ threaded replies, with creators replying and adding custom personas, strongly resembles research systems that simulate
audience feedback with LLM personas for video creators. I cannot name one specific paper with confidence. The general idea
(LLM agents with personas posting and replying in a social-media-like thread) is the "social simulacra" line of work (Park et al., UIST 2022).
The video-to-comments pipeline itself felt like a creator-feedback paper from around 2024–2025 (perhaps CHI or UIST) that I do not remember in detail.

Choices that came from that general knowledge rather than from the design:
- Reading the system as a pre-publication feedback tool for creators, and framing the UI as a video-platform watch page with a comment section.
- Persona descriptions that include a commenting style (length, tone, slang), plus the "realistic, varied, include critique"
  instructions in the model_5 prompt, as in social-simulacra-style prompting.
- Two-level threads with @mentions, likes and Top/Newest sorting (from familiarity with real video platforms, not from a paper).
- "Panel" as frame + dialogue window (the identifier `panel_dialogues` suggested comic-style panels; the pairing rule is mine).

Everything else (thresholds, counts, prompts, persona list, storage, models used locally) was my own choice.
