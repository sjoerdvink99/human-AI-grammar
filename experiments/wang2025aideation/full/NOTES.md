# NOTES — decisions the design did not determine

The design (`design.json`) fixed the seven processes, their actors, the representations and their contents, the counts
"eight" (brainstorm) and "five" (both refinement modes), "50 related images with additional batches on scroll", and the
six keyword facets. Everything below was my choice.

## Stack and libraries

| Decision | Choice |
| --- | --- |
| Stack | Single npm package: Vite + React 18 + TypeScript client, Express + TypeScript server run with `tsx`. No CSS framework, no state library. |
| Validation | `zod` on every request body and every model output. |
| Uploads | `multer`, disk storage in `server/data/uploads`, png/jpg/webp/gif only, 10 MB limit. |
| Tests | `vitest` unit tests (score spreading, output validators, SVG sanitiser, reducer), `tsc --noEmit`, and a Playwright end-to-end walk script (`tests/e2e-walk.mjs`). |
| Persistence | App state in `localStorage` (rounds, ideas, selection, current search); generated images and uploads on disk. No database. In-flight steps are marked "interrupted" after a reload. |

## Model provider and model steps

| Decision | Choice |
| --- | --- |
| Provider function | `callModel()` in `server/llm.ts` spawns `claude -p --output-format json --system-prompt … [--json-schema …]` with `CLAUDECODE` removed; prompt via stdin; `--tools ""` for text-only steps. A semaphore limits concurrent CLI processes (default 6). Timeout 180 s (240 s for images). |
| Model choice | `sonnet` for all roles, overridable via `MODEL_TEXT`, `MODEL_IMAGE`, `MODEL_VISION`. model_2/3/5/6 share the text model but have separate system prompts and prompts. |
| Structured output | Descriptions and keywords use `--json-schema` and are re-validated with zod; one automatic retry on validation or CLI failure. |
| model_1 (vision-language) | Same CLI with only the `Read` tool allowed and `--add-dir` limited to the upload folder; the model is told to read the image file. Web reference images are downloaded server-side first (content-type checked, 15 MB cap). Caption = 2–4 sentences on scene, structures, style, lighting, palette, viewpoint. |
| model_4 (image generation) | No image model is available without an API key, so model_4 is an LLM that paints a 640×360 SVG "concept painting" (gradients, layered silhouettes, atmospheric perspective, no text). Output is extracted and sanitised (scripts, event handlers, foreignObject and external hrefs removed). Swappable in `generateImage()`. This is the largest deviation from the intended system: images are stylised vector paintings, not photoreal/painterly raster concept art. |
| model_4 input | The description plus its extracted keywords (the design's state before model_4 contains both). |
| model_3 output format | One call per collection; per description a record `{theme, content, artStyle, lighting, colorPalette, shotAngle}` of 1–5 short lowercase keywords, deduplicated. The design's six facets are used for every *_keywords, not only for the opened idea. |
| Description format | `{title, description}`; title 2–6 words (my addition so cards have a label), description 60–120 words of purely visual content. |
| Creative scores | Represented as numbers in [0,1]. The designer sets a low–high creativity range (default 0.20–0.90); n scores are spread evenly across it (8 for brainstorm/related scene, 5 for refinements) and shown as a bar strip. All n descriptions are generated in one call, each told its own score; the prompt defines 0 = faithful/conventional, 0.5 = clear twist, 1 = bold reinterpretation. For combine, the score means how strongly the reference is merged; for refine, how freely the instruction is interpreted. One shared range is used by every process (the design says processes share creative_scores). |
| Prompts | System prompt for model_2/5/6: "senior environment concept artist … purely visual descriptions: setting, structures, composition, style, lighting, palette, shot angle". Full prompts in `server/models.ts`. |
| Related scene (P7) | model_2 receives the current description plus the request, and is told to keep the world's visual language but show a new place/moment/viewpoint; the image is not re-captioned (as the design says). Count: 8, same as brainstorm (design gave no count). |
| Image search tool | Wikimedia Commons API (keyless), `gsrlimit=50`, `gsroffset` for the next batch, 480 px thumbnails; Openverse as fallback (20 per page, fetched until 50). The keyword is sent as-is. |

## Layout and interaction

| Decision | Choice |
| --- | --- |
| Layout | Three columns, dark theme: left input panel (specification, optional image dropzone, creativity range, Brainstorm button); centre ideas overview; right detail panel that appears when an idea is opened. |
| Ideas overview | Every generation is a "round" (newest first) with a coloured kind badge, its input summary, a link to the parent idea, progress status, the caption when one was made, and a 16:9 card grid. Rounds can be removed. Earlier rounds are always kept for comparison. |
| Process 1 vs 2 | One Brainstorm button: if a reference image is uploaded it runs process 2, otherwise process 1. |
| Progressive loading | The client chains endpoints (caption → descriptions → keywords → images) so cards show skeletons, then titles, then images as each finishes; each card shows its creative score. Several rounds can run in parallel. |
| Regeneration | "Regenerate image" in the detail panel, "Retry" on failed cards, "Retry" for failed keyword extraction. Descriptions are not regenerated individually; run the process again. |
| Detail panel (P3) | Large image, title, score badge, description, keywords grouped by the six facets as clickable chips, download link, then tabs: References / Refine by instruction / Related scene. |
| Reference search (P4) | Clicking a chip highlights it and opens the References tab; 3-column square grid; an IntersectionObserver sentinel loads the next batch of 50 when scrolled to the bottom. Hover shows title and credit. |
| Combine (P5) | Clicking a reference selects it and shows a sticky combine bar (thumbnail, compact creativity control, "Combine (5)"). The caption is shown on the resulting round. |
| Loop close (P5/P6) | Selecting a variation in a combine/refine round makes it the opened idea; the keyword search results stay so the designer can combine again or refine again. |
| Keyboard | ⌘/Ctrl+Enter submits text fields. |

## Things not implemented / known limits

- No real image-generation model (SVG stand-in, see above).
- No authentication or multi-user sessions; one local session in the browser.
- Reference-image licences are shown only as credits on hover.

## Did the design remind me of a published system?

Yes, partly. The combination of (a) brainstorming many concepts from a text spec with an image model, (b) extracting
keywords per idea and using them as image-search queries, and (c) recombining a found reference with the current idea
reminded me of CHI/UIST-style creativity-support research on reference-based ideation for designers — in particular
**CreativeConnect** (Choi et al., 2024, reference recombination via extracted keywords) and **GenQuery** (Son et al., CHI 2024,
generative visual search for designers). I do not recognise one specific paper that matches this design exactly
(environment concept art, six keyword facets, "creative scores", related scenes), so I did not reproduce any particular
system's interface.

Choices influenced by that background knowledge rather than by the design:
- Presenting extracted keywords as clickable chips that double as search entry points (the design says "clicks one of its
  extracted keywords", but the chip styling and facet rows come from how such tools usually look).
- Keeping every generation as a visible round/history so designers can compare and backtrack, a common pattern in these
  creativity-support tools.
- Interpreting "creative scores" as a spread of creativity levels from conventional to divergent, one per output
  (the design only says "different creative scores").

Everything else (stack, prompts, SVG stand-in for image generation, Wikimedia search, layout) came from the design text and
practical constraints of this environment, not from a known system.
