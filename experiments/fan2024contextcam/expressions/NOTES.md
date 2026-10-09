# NOTES — decisions the design did not determine

The design gives seven process expressions and their connections. Its `goal`, `description`, process names and descriptions, `representations`, `references` and `images` are all empty. Everything below was therefore my own choice.

## Purpose and meaning of representations
- **Overall purpose**: I read the system as a *context-aware AI painting companion*. The evidence was paint_request, positive/negative prompts, image generation, captioning, editing models, and "themes"/"topic". There was no goal text.
- **context (record)**: the design only says that a *tool* extracts it from the request. I chose deterministic situational context: request text, date, weekday, time of day, season, upcoming holiday (within 14 days, from a fixed list), keywords (stop-word filtered), mood words and colour words (from fixed lexicons). For photos it adds width/height, orientation, average colour, brightness and tone. No network lookups (weather, location, news) are made, to keep the tool deterministic and private.
- **standard_vector / vice_vector**: the names are not explained. I interpreted "standard" as *direct relevance of each context field to the request* and "vice" as *value as a secondary/alternate ("vice-", deputy) angle*. Both are per-field scores in [0,1], shown as paired bars. The two vectors line up with the selected_context / alternate_context outputs of the following select step. This interpretation is the most uncertain one in the build.
- **selected_context / alternate_context**: these are subsets of the context record's fields. The model returns field names, and code validates them against the record. alternate_context must not overlap selected_context; if it is empty, code falls back to the field with the highest vice score.
- **Process 5's select** yields only selected_context_2 (no alternate), exactly as the expression says.
- **themes**: 5 items of the form "Title: one sentence"; 3–6 are accepted after validation. When an alternate context exists, the prompt asks for 3 primary themes and 2 alternate ones.
- **image_ideation**: labelled lines (Subject / Composition / Palette / Light / Style / Mood).
- **editing_model (categorical)**: I invented the fixed set `local_edit | restyle | compose | repaint`. Each value maps to a different model_7 configuration (an extra system-prompt clause).
- **conversation_history**: a server-side log of user and system turns (requests, chosen themes, paint requests, edit instructions, advice questions, captions, suggestions). It is rendered as timestamped lines.
- **preferences (record)**: `{favorite_subjects[], styles[], palettes[], moods[], dislikes[], notes}`.
- **Process 7** has no assign step in the design, so model_1 selects directly from the context plus the preference fields. future_selected_context can include a `preferences` sub-object. The process ends at future_ideation, and I did not connect it to painting because the design doesn't.

## Model steps
- **Provider**: Claude Code CLI (`claude -p --output-format json --system-prompt …`, `CLAUDECODE` unset), behind `callModel()` in server/provider.js. Text roles run with `--tools ""`. Vision steps (photo description, photo ideation, photo editing) run with only `Read` allowed, with the working directory set to the uploads folder, and the prompt tells the model to read `./<file>`.
- **Model roles** model_1…model_8 each have their own system prompt (Context Analyst, Theme Writer, Creative Director, Prompt Engineer, Preference Analyst, Painter, Image Editor, Captioner). Each role can use a different underlying model through the `MODEL_n` environment variables. By default they all use the CLI's default model.
- **Prompts**: one per operation, in server/pipeline.js, built only from the preceding state's representations. Example: the model_2 themes prompt sees only selected/alternate context (plus photo_description in P5), not the raw request. The request is still available because `request_text` is a context field.
- **Structured output**: the model is asked for JSON. Code extracts the first balanced JSON value and validates or clamps it (vectors clamped to [0,1] and restricted to existing fields; editing_model checked against the enum; lists trimmed). On a validation failure the step retries once with the error appended. Provider failures and timeouts are also retried once. Timeouts are 120 s for text roles and 420 s for SVG roles.
- **Image generation (model_6) and editing (model_7)**: no image model is available, so the model "paints" by writing a self-contained SVG (viewBox 800×600). Editing rewrites the SVG. Photo editing (P5) cannot change pixels, so model_7 writes an SVG that embeds the photo (`href="PHOTO"`, replaced server-side by a data URI) and applies filters and painted overlays.
- **Captioning (model_8) of generated images**: the model reads the SVG source, not rendered pixels.
- **Safety**: model SVG is sanitized (no `<script>`, `<foreignObject>`, `on*` attributes or external hrefs) and is displayed via `<img src="data:image/svg+xml…">`, so it cannot execute.

## Triggers and loops
- P1 is triggered by "Find themes". There is also a "Regenerate themes" control, which reruns only model_2 generate.
- P2 is triggered by clicking a theme card, which runs model_2 expand and model_3 expand. Painting waits for the human specify step ("Paint" button; the paint request may be empty).
- P3 is a loop. Every edit commits a new version of `image_1`, and all versions stay in a thumbnail strip. You can view any version and "Restore" it (restore adds a new version that copies the old one, so history is never lost). After the first edit, the edit field placeholder becomes "Refine again…". Each new version keeps the previous caption; captions are not regenerated after edits, because P3 has no model_8 step.
- P4 advice uses the caption of the latest version.
- P5 is triggered by "Suggest transformations" after choosing a photo. Clicking a suggestion runs the rest of the chain to the edited image, with no extra human gate, because the design has none.
- P6 is triggered by the "Learn my preferences" button. It also runs automatically in the background after every 5 new history entries since the last extraction. That auto-trigger was my choice, since the design gives no trigger.
- P7 is triggered by "Find personalised themes". It requires preferences to exist.

## UI / layout / styling
- A single page with three tabs: **Create** (P1→P2→P3/P4), **Photo** (P5) and **Preferences** (P6→P7).
- Create uses two columns. The left is a "flow" column of step cards: request, context table with standard/vice bars and selected/alternate highlighting, theme cards, idea and ideation with the paint request, then prompts. The right holds the canvas with caption and version strip, then the Edit card (showing revision idea, editing model chip and edit prompt), then the Advice card (a numbered list).
- Photo shows original and edited images side by side.
- Preferences shows the raw history log next to the preference record rendered as chips.
- A collapsible **Process trace** at the bottom lists every transformation with its grammar label, duration and errors.
- Styling is a warm paper palette with a terracotta accent, Georgia for titles and captions, system sans for UI, and blue/ochre for standard/vice.
- Loading states: buttons show "Working…" and are disabled; image areas get an overlay ("Painting…", "Editing…"). Errors appear under the button that started the action and in the trace.

## Engineering
- Node ≥ 20 with no dependencies: a built-in `http` server and vanilla ES-module frontend, with no build step.
- One POST endpoint per transformation (`/api/p<process>/<step>`). The frontend chains them, so each intermediate representation appears as soon as it exists, rather than streaming tokens.
- Persistence is `data/store.json` (history, image versions, preferences) plus `data/uploads/`. All users share a single store (no accounts).
- Verification: a scripted walkthrough of all seven processes against the real CLI completed every step. Typical step times were 4–30 s for text roles, about 75–160 s for SVG painting, and 25–75 s for SVG editing. Four calls hung and were recovered by the timeout-and-retry logic: three timed out once and succeeded on retry, and the first run's `model1_select` hit the client's 300 s header timeout before retry logic existed. Two of the recovered steps took 15–20 minutes of wall-clock time; the cause is unknown (it may have been machine sleep pausing timers).
- Tests: `node --test` with `MODEL_PROVIDER=mock` covers tool_1, the validators and sanitizer, and every route of all seven processes.

## Did the design remind me of a published system?
Not of one specific system I can name with confidence. The overall shape reminded me of LLM-orchestrated creative pipelines: an LLM breaks down a request, writes positive and negative prompts for a diffusion model, a captioner closes the loop, and an LLM chooses among several image-editing models. That is the general pattern of systems like Visual ChatGPT / HuggingGPT-style tool orchestration, and of "AI painting agent" papers that use date/time/holiday context and user memory. I could not identify the exact paper behind "standard vector" / "vice vector".

Choices that came from this general background knowledge rather than from the design:
- The **positive/negative prompt** convention for model_6, and making them comma-separated descriptor lists (this is Stable Diffusion practice; the design names the two prompts but not their format).
- Treating context as **date, time of day, season and holidays**, which is typical of "context-aware companion" agents. The design only says "context" extracted by a tool.
- The **editing-model menu** (local edit/inpainting-like, restyle, compose/add-remove, full repaint). This mirrors the kinds of editing models such orchestrators choose between (inpainting, instruction-based editing, style transfer).
- Reading **vice** as "second-in-line/alternate", which I based on the pairing with alternate_context rather than on any known system.
