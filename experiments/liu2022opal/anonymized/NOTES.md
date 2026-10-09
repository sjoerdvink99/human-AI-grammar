# NOTES — decisions the design did not determine

The design gives only structure: 19 processes, roles and media, actors (`model_1`, `model_2`, `model_3`, `tool_1`,
`tool_2`, `human`), and which identifiers are shared. It has no name, goal, description, process descriptions,
representation descriptions, references or images. **Everything about meaning is my decision.**

## What the system is for

| Decision | Choice |
| --- | --- |
| Domain | A visual ideation / illustration workbench: a source text is turned into keywords, keywords into image prompts, prompts into images, images into a moodboard. Chosen because the design is a text → keyword lists → expansion → prompt composition → image generation pipeline, with a separate retrieval library and a final visual board. |
| r1 | A pasted source text (article, brief, story). A sample news paragraph is one click away. |
| r2 / r3 | Two parallel keyword lists from one generation step. I chose **subjects** (what to depict) and **tones** (how it should feel), the two most useful axes for illustration. |
| r5 / r7 | Related subjects / related tones from expanding one keyword. Expansions accumulate (deduplicated) across expansions. |
| r8 | Prompt **modifiers** (medium/style phrases such as "watercolor painting"). Six defaults; the user can add, remove and toggle them. Only *active* modifiers are combined — otherwise 3 keywords × 6 modifiers would be 18 images per click. |
| r9, r12, r15, r18 | Checkbox selections in each of the four keyword lists. |
| Compose (P4–7, P14) | Every checked keyword × every active modifier → `"keyword, modifier"`; with no active modifier, the keyword alone. |
| r29 (P17) | "Keyword combinations": checked subjects (r9 ∪ r15) × checked tones (r12 ∪ r18) → `"subject, tone"`; if one side is empty, the other side's keywords alone. Recomputed live, not stored. |
| r21 | 24 hard-coded seed art-style names (Art Nouveau, Bauhaus, Ukiyo-e, Risograph…). |
| r22 / r23 | One instruction per style ("describe this style for an illustrator…"); model_1 answers all of them in a single batched call to save time (one CLI call instead of 24). |
| r24 / r25 | Style records `{name, description}` + a numeric vector per style. |
| model_2 "translate" to numeric | No embedding API is available through the Claude CLI, so model_2 scores text on **12 named style axes** (warm, bright, saturated, contrast, complexity, realism, organic, energetic, playful, gloomy, textured, vintage) in [0,1]. This makes the vectors interpretable, so they are shown as small bar charts rather than raw numbers. Scores are clamped and the vector length is validated. |
| tool_2 match | Cosine similarity of vectors centred at 0.5 (so neutral scores don't dominate); top 6. Implemented client-side. |
| r26 / P9 | Free-text style search ("warm, hand-made, nostalgic"). The query vector is shown as bars. |
| P10 trigger | The user picks a keyword combination from a dropdown and presses "Match styles". |
| r40 | Eight hard-coded **composition presets** (close-up, wide shot, bird's-eye, isometric…). The design marks r40 as an artifact collection with no producing process, so it is fixed content. |
| Style prompts (P11, P12) | `"combo, in the style of NAME (DESCRIPTION)"` — the description is included so the image model knows what the style looks like. |
| r45 / r48 / r50 | Quick-generate tab: own subject × modifiers (P14), exact prompt sent verbatim (P15), and a passage the image model reads directly (P16, a separate prompt template). |
| model_3 (image generator) | No image API is available, so model_3 draws **SVG illustrations** (512×512, no text/script/external refs, < 12 KB). Output is validated and sanitized (`sanitizeSvg`: extract `<svg>…</svg>`, strip scripts, event handlers, foreignObject, external hrefs) and displayed via `<img>`/`<image>` data URLs so nothing in it can execute. Swapping in a real image API means changing `generateImage`. |
| r52 / r53 | Board records `{id, prompt, svg, status, source process, mode, createdAt}`; versions of r52 are stored as `{removed, pinned}` overlays so Undo restores the previous version without losing images generated since. The visual r53 is an SVG canvas laid out deterministically: pinned group first, then one group per source process, newest first, grid of 150 px tiles. |
| P19 modify | Selection on the canvas by click, shift/cmd-click, or drag-lasso; operations Pin, Unpin, Remove; Undo walks back through versions (last 50 kept). |
| P8 trigger | Runs automatically on the first library request if `data/library.json` doesn't exist; "rebuild" button re-runs it. |

## Generative handling (`~`)

- Every generative step has a loading state (spinners; pulsing placeholder tiles on the board) and an error display.
- Images are generated per prompt in parallel (server caps at 3 concurrent CLI calls) and land on the board as they finish.
- Failed tiles can be retried; finished tiles can be regenerated from the detail panel. Brainstorming can be re-run.
- Batches are capped at 6 images; the button says how many will be generated and hovering shows the prompts.
- Pending tiles that are interrupted by a page reload are marked as failed so they can be retried.

## Model prompts and configuration

- One function, `callModel(role, prompt, schema)` in `server/llm.ts`, runs `claude -p <prompt> --output-format json --model <m> --system-prompt <s> --tools "" --no-session-persistence --json-schema <schema>` in an empty temporary directory with `CLAUDECODE` removed from the environment, and reads `structured_output`.
- model_1 = `sonnet`, system prompt "creative director"; model_2 = `haiku`, system prompt "deterministic scoring function"; model_3 = `sonnet`, system prompt "illustrator who draws by writing SVG". Overridable with env vars.
- All outputs use JSON Schemas; results are additionally validated in code (non-empty, deduplicated lists, correct array lengths, clamped numbers, SVG checks).
- Prompt texts are in `server/models.ts` (one function per model operation).

## Stack, layout, styling

- Vite + React 19 + TypeScript, zustand (with localStorage persistence for the session), Express run with tsx, vitest. No UI library.
- Layout: two panes. Left: tabs **Brainstorm** (P1–7, P17), **Styles** (P8–13), **Quick generate** (P14–16). Right: the always-visible **Moodboard** (P18–19), with a detail panel for the clicked image (full prompt, source process, retry/regenerate, download SVG).
- Styling: light, neutral palette with a single blue accent; system font; compact 13–14 px text.
- Persistence: style library on disk (`data/library.json`); keywords, modifiers and the board in localStorage.
- Ports: API 8787, Vite dev server 5173 (proxying `/api`).

## Verification status

- `npm run typecheck`, `npm test` (7 tests for compose, match, layout, SVG sanitizing) and `npm run build` pass.
- Every API endpoint was exercised against the real CLI: keywords (~3.5 s), expand (~4 s), image (~11 s, valid SVG), embed (~3 s), and the library build (24 styles, 12-dim vectors). The production server serves the built UI.
- I did not click through the UI in a browser; the UI flows were checked by type checking and building only.

## Did the design remind me of a published system?

Yes. The shape — a news/article text turned by a language model into **keywords and tones**, expanded, combined with
styles into prompts for a text-to-image model, producing many images to browse — strongly reminded me of
**Opal (Liu, Qiao & Chilton, "Opal: Multimodal Image Generation for News Illustration", UIST 2022)**, which guides
illustrators from article text to keywords, tones, icons and styles and generates batches of images. The style
library with similarity matching also loosely resembles approaches that recommend art styles for a mood or tone.

Choices that came from that recollection rather than from the design:

- Reading r2 / r3 as **subjects and tones** (Opal's keyword/tone split) rather than some other pair of lists.
- Making the domain illustration of a source text (and the sample text being a news article).
- Interpreting r21–r25 as a **library of art styles** matched to tones/keyword combinations, and r8 as style/medium prompt modifiers.
- Generating images in batches from keyword × style combinations to explore breadth.

Choices that did **not** come from Opal: the 12-axis interpretable style vector (forced by having no embedding model),
SVG as the image medium (forced by having no image model), the composition presets for r40, the moodboard with
pin/remove/undo for P18–19, and the overall two-pane layout. I did not consult Opal or any other source while building.
