# NOTES — decisions the design did not determine

The design fixed the processes, actors, operations, and representations. Everything below was my choice.

## Stack and infrastructure
- **Libraries**: Node 20 + Express (API), React 18 + Vite + TypeScript (UI), zod (validating model outputs), tsx (running TS server), concurrently (dev). No UI component library and no state library: React state plus a `useRef` session object.
- **Model provider**: all model steps call `callModel()` in `server/llm.ts`, which spawns `claude -p --output-format json --model sonnet --system-prompt … --tools ""` with `CLAUDECODE` removed. The model alias can be overridden with `CLAUDE_MODEL`.
- **Distinct model roles**: model_1–model_5 each have their own system prompt (Context Selector, Topic Agent, Artist Agent, Tool Manager, Personalization Agent). model_6, model_7, and model_8 have their own system prompts too.
- **Diffusion models (model_6, model_7)**: there is no image API, so the LLM paints and edits **SVG** (768×768). This sits behind `generateImage` / `editImage` / `editPhoto` so a real diffusion backend can be swapped in. Images display through `<img src="data:image/svg+xml…">`, so scripts never run. The SVG is also sanitized: no script, foreignObject, event handlers, or external URLs.
- **Photo editing (model_7 on a photo)**: the LLM can't change pixels. It returns `<defs>` (optionally a `photo-filter` applied to the photo, used for style or lighting changes) and `<layers>` drawn on top. The server composites these over the original photo as an SVG.
- **Vision (model_8)**:
  - Uploaded photos are written to a fresh temp dir and described by `claude -p` with only the `Read` tool and `--add-dir` limited to that dir.
  - Generated images are described from their SVG source. That source is the image's exact encoding, so there's no rasterization.
- **Structured output**: JSON requested in the prompt, extracted (fence-tolerant), validated with zod, and retried once with the validation error appended.
- **Persistence**: preferences go in `data/preferences.json` (a single local user; new extractions merge with the previous ones). The conversation and image versions live in browser memory only. Sensor settings are kept in `localStorage`.

## Data formats
- `context`: record with keys `time, location, weather, screen_content, facial_expression, music`. Empty readings are omitted.
- `standard_vector` / `vice_vector`: `{key: 0..1}` for every present context key, clamped server-side.
- `selected_context` / `alternate_context`: subsets of the context record. The server drops any key that isn't in the collected context, so the selection always refers into `context`. 1–3 selected, 1–2 alternate.
- `themes` / `photo_suggestions` / `future_themes`: exactly 3 strings ("Title — sentence"), enforced by validation (the process 2 description says "three recommended themes"). In process 1, two themes come from the typical context and one from the alternate context. This is my reading of how the vice vector is used.
- `editing_model`: an enum of 6 methods: `instruct_edit, inpaint_add, remove_replace, style_transfer, background_replace, color_light`.
- `positive_prompt` / `negative_prompt`: comma-separated keyword prompts in diffusion style.
- `suggestions`: 1–6 one-sentence strings that start with a verb.
- `preferences`: `{subjects[], styles[], themes[], summary, updated_at}`, at most 6 items per list.
- `conversation_history`: a plain-text transcript built from the chat items (user turns, agent texts, offered and chosen options, image prompts and captions, suggestions).
- Photos are downscaled in the browser to ≤768 px JPEG.

## Context sensing (tool_1)
- Browsers can't read screen content, facial expression, or the music playing. So a **Sensors drawer (📡)** has a text field for screen content, a menu for facial expression, and a text field for music. A **"Simulate readings"** button fills in sample scenarios.
- Time is read from the device. Geolocation is opt-in. Live weather from Open-Meteo is opt-in and only used when geolocation is on; coordinates are rounded to 2 decimals. If weather is typed in manually, that value is used instead.

## Triggers and flow
- **Process 1** starts from the "Recommend" chip or from typed text while no idea is in progress. **Process 7** replaces it when saved preferences exist and "Personalize recommendations" is on. That's how I implemented "when a returning user starts another creation".
- **Process 2's** paint request is the "Paint" chip (default text "Paint it") or any typed message after an image idea exists.
- **Process 3 vs 4**: after an image exists, the composer has an **Edit / Advice** toggle, and the Advice chip sends a default advice request. I didn't add an intent classifier, because that would be a model step the design doesn't have.
- **Process 3 loop**: every edit adds a new image version to the chat. Older versions stay visible with "Continue from this version". The loop ends whenever the user stops editing.
- **Process 4**: suggestions are not applied. Each has a "use as edit" link that only pre-fills the composer in Edit mode, so the user still runs process 3 themselves.
- **Process 4 input**: `image_caption` is the caption of the originally generated image, because the design doesn't recaption after edits. The current image's SVG is always sent.
- **Process 5** starts from the "Photo" chip (file picker). The next typed message is the `photo_request`. Its result (`photo_edit`) is shown and not fed into process 3, since the design connects process 3 only to `image_1`.
- **Process 6** runs from a **"Finish"** chip. It shows the extracted preferences, saves them, and offers "Start a new conversation".
- **Connection I added**: after `future_ideation` (process 7), the "Paint" action uses it in place of `image_ideation` for process 2's model_4 → model_6 → model_8 steps. The design ends process 7 at `future_ideation` and doesn't connect it to image generation. I added this so the personalized flow doesn't dead-end. Remove it in `App.tsx` (`developFutureTheme` sets `image_ideation`) to be strictly faithful.
- **Regeneration controls**:
  - "Suggest others" on unchosen theme or suggestion cards re-runs model_2 with the same inputs.
  - "Regenerate" on generated images re-runs model_6 with the same prompts and adds a new version.
  - Failed steps show an error bubble with "Retry", which re-runs the flow.
- **Loading states**: a typing bubble names the agent working on each step (for example "Tool Manager: choosing an editing method…").

## Layout and styling
- A single phone-frame chat (400×840, full-screen on small viewports), with a header, a scrolling chat, a row of shortcut chips (Recommend, Paint, Advice, Photo, Finish), and a composer. Header buttons open the Sensors and Preferences drawers.
- Agent messages are labeled with the agent name and the design identifier (for example `image_ideation`) for traceability.
- The context card is a table of the collected items, with twin bars for standard (purple) and vice (orange) relevance, ● for selected and ◐ for alternate.
- Themes are numbered cards; the chosen card is highlighted and the others dimmed. Prompts and edit prompts sit in a collapsible "Prompts" section under each image. The editing method is shown as a chip.
- Purple/peach palette and system font. The app is named "Muse".

## Model prompts (summary; full text in `server/agents.ts`, `server/imageModels.ts`, `server/vision.ts`)
- **model_1 assign**: score each context item 0–1 for a typical idea and for a surprising alternative.
- **model_1 select**: choose keys guided by the vectors (or by preferences in process 7), using only the allowed keys.
- **model_2 generate**: 3 themes, with different framings per kind:
  - default: two typical and one alternative
  - photo: adaptations of the photo
  - future: fit preferences and context
- **model_2 expand**: 2–3 sentences on story and mood.
- **model_3 expand**: a 4–6 sentence visual description (subject, composition, palette, lighting, style, mood). Revisions say what changes and what stays the same.
- **model_3 generate (advice)**: 3–5 verb-first suggestions, not applied.
- **model_4 translate**:
  - diffusion: keyword positive and negative prompts
  - edit: an imperative ≤40-word instruction that names the region
- **model_4 select**: pick one method from the enum with descriptions.
- **model_5 extract**: lists of subjects, styles, and themes plus a summary, merged with the previous preferences.
- **model_6**: an SVG painter that is told to honour the negative prompt.
- **model_7**: an SVG editor with per-method guidance about what to preserve.
- **model_8**: a factual 2–4 sentence description, including element positions for photos.

## Verification performed
- `npm run typecheck`, `npm test` (3 unit tests: JSON extraction, SVG sanitization, tool_1), and `npm run build` all pass.
- Every API step of processes 1–7 was run end to end against the real CLI with curl. That includes vision on a JPEG photo and the photo composite edit.
- The UI was built and served through Vite with a working API proxy. It was **not** clicked through in a real browser, so UI interaction bugs are possible.

## Did the design remind me of a published system?
I don't confidently recognize this as one specific published system. The combination is distinctive: a mobile assistant, context from screen, face, weather, and music, "standard" and "vice" relevance vectors, and Topic, Artist, Tool Manager, and Personalization agents. But I can't name the paper, and I didn't look anything up.

Parts of it remind me of known patterns, and these influenced some choices:
- The **Tool Manager choosing among image models and writing their prompts** is like Visual ChatGPT / HuggingGPT-style tool orchestration. My **list of editing methods** (instruction-based editing like InstructPix2Pix, inpaint add, remove/replace, style transfer, background replacement, colour/lighting) comes from that general knowledge of diffusion editing tools, not from the design. The design only says "conditional diffusion image editing model" with an "appropriate editing method".
- **Positive/negative prompt pairs** written as keywords follow common Stable Diffusion practice.
- **Producing two typical themes plus one alternative** from the standard and vice vectors is my own interpretation, not borrowed from a known system.
