# Implementation notes — decisions the design did not determine

The design gave 19 processes, the actor roles, and a one-paragraph description. It gave no
representation descriptions, no references, and no images. Everything below is my choice.

## Stack and infrastructure
- **Stack:** Node + Express + TypeScript backend (run with `tsx`), React 18 + Vite frontend, plain CSS. No UI library and no state library.
- **Model provider:** a single `callModel()` in `server/provider.ts` spawns `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … [--json-schema …]` with `CLAUDECODE` removed from the environment. The prompt goes in on stdin. When a schema is given, the function uses `structured_output` and falls back to parsing `result`.
- **Model per role:** model_1 = `sonnet`, model_2 = `haiku`, model_3 = `sonnet`. Each can be overridden with `MODEL_1`, `MODEL_2`, `MODEL_3`.
- **Persistence:**
  - `data/style_kb.json`: the prebuilt knowledge base, committed.
  - `data/style_descriptions.json`: a cache of the model_1 descriptions.
  - `data/gallery.json` and `data/images/*.svg`: gallery records and images, git-ignored.
  - Browser `localStorage`: headline, article, suggestions, expansions and selections, so a reload keeps the session.
- **Job handling:** images generate on an in-memory FIFO queue on the server, 3 at a time. The client polls `/api/gallery` every 2 s while any item is pending. Items still pending when the server restarts are marked `error: interrupted`.

## Substitutions forced by "no API key"
- **model_3 (text-to-image):** the language model renders each prompt as one standalone 512×512 SVG. Its system prompt asks it to imitate the requested style with vector means and to leave out text. Before an SVG enters the gallery, `sanitizeSvg` checks it: it must contain `<svg>…</svg>`, and it loses `<script>`, `<foreignObject>`, `on*` handlers and external hrefs. Images are also served with a `script-src 'none'` CSP and shown through `<img>`. Each call is retried once if the output is invalid.
- **model_2 (sentence embedding):** the language model rates a text from 0 to 10 on 48 fixed axes, which gives a 48-dimensional vector. The axes cover technique, era/culture, mood and subject affinity; they are listed in `server/model2.ts`.
  - "Asymmetric" here means two different instructions: passages (style descriptions) are rated on "how strongly the style exhibits each axis", queries on "how strongly a style suited to this query should exhibit each axis".
  - Passages are embedded **one per call**. In an early 5-per-call batch the model misaligned rows: Rococo got Romanticism's vector.
- **tool_2 match:** cosine similarity after subtracting the mean passage vector from both sides; it returns the top 10. In an offline comparison of four variants (raw, centred, self-centred, z-scored), centring was among the best.

## Representations (inferred contents)
- `article` is the body text; `headline` is a separate input field. The design treats headline_1 as its own artifact.
- `keywords*` / `tones*`: exactly 10 each, enforced in code by `cleanList` (trim, strip numbering, dedupe, ≤ 60 characters) plus a retry. The prompt asks for keywords of 1–3 words and tones of single emotion words.
- `keyword_icons*` / `tone_icons*`: 10 concrete, depictable objects, symbols or scenes of 1–4 words. The result is accepted if at least 8 valid items remain after cleaning.
  - Expansions are kept **per term**, so several keywords and tones can be expanded at once.
  - Collapsing an expansion also deselects its concepts.
- `style_catalog*`: 125 styles I curated in `server/styles.ts`: 40 art movements, 25 painting/drawing media, 20 printmaking/graphic, 20 photography, 20 digital/3D/craft.
- `style_descriptions*`: 2 sentences on medium/technique, palette, line/texture, composition, typical subjects and mood. They are generated in batches of 25 per model_1 call; each request is the composed prompt "Describe the defining visual characteristics of the artistic style X".
- `default_generation_styles*` = `editorial photograph`, `oil painting`, `mixed-media collage`. The design says "photo, painting, and collage"; the exact wording is mine.
- `default_explorer_styles*`: 12 predefined styles, including watercolor, pencil sketch, linocut, ukiyo-e, Art Deco, Pop Art and Surrealism.
- **Prompt composition (tool_1):** `"<subject>, <style>"`. A custom prompt and the headline are passed through unchanged.
- `subject_palette*`: the deduplicated union of the **current** selections (keywords, tones, keyword concepts, tone concepts). It does not keep items that were selected and then deselected.
- `style_subject` / `searched_style_subject` / `default_style_subject`: the design has three separate selections; the UI uses **one** shared subject picker (the palette) for all three style lists. The selected styles are kept separately per list.
- `gallery` record: `{id, subject, style, text (prompt), source (which process), status, file, error, createdAt}`. It is newest first and shows the subject, the style and the producing process.

## Triggers and interaction
- **Process 16 (headline):** runs automatically when "Analyze article" is clicked and a headline is present.
- **Process 10:** clicking a palette subject immediately runs the subject→styles search and switches to the "Recommended for subject" tab.
- **Processes 4–7:** one "Illustrate N … (M images)" button per list (keywords, tones, keyword concepts, tone concepts). Each generates every selected item × 3 default styles.
- **Processes 11–13:** three tabs in the style browser (Recommended / Search / Predefined), each a checkbox list, with one sticky "Generate N images" bar for the active tab.
- **Process 19:** each gallery card has a checkbox that marks it for removal, and a "Remove N" button deletes the record and its file. There is no undo and no trash; the design compares no versions.
- **Handling `~` outputs:**
  - Loading text or spinners appear while model_1 or model_2 is working.
  - Pending cards show a spinner; failed cards show the error and a **Retry** button (a regeneration affordance I added).
  - Errors appear as a dismissible toast.
- **Extras not in the design, all small:** a lightbox with the full prompt and an SVG download, similarity bars on style matches, and a limit of 60 images per request.

## Layout and style
- Three columns: **Article** (input → summary card, keyword and tone chips, concept groups) | **Style browser / Custom** tabs | **Oeuvre** gallery grid. They stack into one column below 1100 px.
- Neutral warm-grey background, white panels, a single blue accent. Chip colors: keywords blue, tones rose, concepts green.
- A selected chip gets a dark border and a ✓; the ⤢ button on a chip expands it.

## Model prompts (summary; full text in code)
- **model_1 suggest:** the article plus "exactly 10 keywords (subjects: roles, places, objects, events, topics) and 10 emotional tones (single mood words, most fitting first)", as structured JSON.
- **model_1 expand:** "10 concrete, depictable objects/symbols/scenes that represent the keyword / could express this emotion; avoid abstract words".
- **model_1 describe:** an art-historian system prompt with batched requests, returning `{name, description}` pairs that are checked against the catalog names.
- **model_2:** a "sentence encoder" system prompt, the axis list and the texts, returning `vectors` of exactly 48 numbers each, clamped to 0–10.
- **model_3:** a "text-to-image model whose output format is SVG" system prompt and the prompt text, returning SVG only.

## Verification performed
- `npm run typecheck`: clean. `npm test`: 8/8 passing (composition, palette, matching, sanitising, list cleaning).
- **Walked through the API:**
  - Model steps: processes 1, 3, 9, 10.
  - Generation: processes 4, 7, 13, 15, 16.
  - Curation: removal (19) and retry.
- **Walked through the UI in headless Chromium:** analyze → select → expand → palette → recommend → generate → gallery.
- Not separately exercised in the UI: processes 6, 11, 12 and 14. They use the same `/api/generate` path with different `source` values, and the API accepted 11 and 12.
- **Known weakness:** recommending styles from a subject alone (process 10) is plausible but loose, because a 48-axis LLM-rated vector is a coarse stand-in for a real sentence-embedding model. Searching with a style phrase (process 9) works well.

## Did the design remind me of a published system?
Yes. The design strongly resembles **Opal** (Liu, Qiao, Chilton et al., "Opal: Multimodal Image Generation for News Illustration", UIST 2022). Several signals point to it:
- news illustration;
- keywords and tones from GPT-3, expanded into "icons";
- three default styles (photo, painting, collage);
- a sentence-embedding style search with asymmetric retrieval;
- the word **"Oeuvre"** for the gallery;
- the article headline as a direct prompt.

I did not look the system up. **Choices influenced by my memory of Opal rather than the design:**
- Calling the expanded concepts "visual concepts" and treating them as depictable *icons* (concrete objects/symbols). The design's identifier `keyword_icons` hints at this, but my prompt wording ("concrete, depictable objects, symbols or scenes") follows my recollection of Opal's icon idea.
- The rough three-pane arrangement of article/suggestions, exploration controls and a growing gallery. This is only a loose recollection; the specific layout, colors and widgets are my own.
- Prompt composition as a plain `"subject, style"` concatenation, which I recall as typical of that work's prompt structure (and of text-to-image prompting at that time generally).

Everything else came from the design text or my own defaults: the 125-style catalog contents, the 48-axis embedding substitute, SVG image generation, the job queue, the curation UI, the retry affordance and all prompt wording.
