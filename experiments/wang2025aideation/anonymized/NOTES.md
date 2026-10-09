# NOTES — decisions the design did not determine

The design gives seven expressions, with opaque identifiers (`r1`…`r28`). It has no goal, no system
or process descriptions, no representation descriptions, no references and no images. Everything
below beyond the types and the step order is my choice.

## Meaning of the representations
| id | chosen meaning |
|---|---|
| r1 | the user's idea for an image (free text) |
| r2 (numeric*) | three generation settings: number of variants (1–6, default 4), divergence (0–1), detail (0–1). The versions r2_1…r2_5 are the same settings panel, editable at any time. Each step uses the values present when it starts. |
| r3/r8/r18/r22/r26 | text‑to‑image prompts |
| r4/r9/r19/r23/r27, r13 | keyword phrases extracted from each prompt (one list per prompt) |
| r5/r10/r20/r24/r28, r11 | one image per prompt |
| r6 | an uploaded reference image (PNG/JPEG/WEBP/GIF, up to about 5 MB) |
| r7 | a description of r6 written as a prompt writer would |
| r12 | the current prompt |
| r14 (selection language) | one keyword chosen from r13 |
| r15 (visual*) | images from the image library that match the keyword |
| r16 | the reference image picked from r15 |
| r17 | a description of r16 focused on the selected keyword |
| r21 | a free‑text edit instruction |
| r25 | a "new direction" instruction, interpreted with the current prompt as context |

## Model and tool steps
- **Provider**: the local Claude Code CLI via `callModel` (`server/model.js`). It runs `claude -p`
  with `--output-format json`, `--no-session-persistence`, `--system-prompt` (one per role),
  `--json-schema` for structured output, and `--tools ""`. Only model_1 gets the `Read` tool,
  limited to a temporary directory that holds the image. `CLAUDECODE` is removed from the
  environment. Each call runs in an empty temporary working directory.
- **Image generation (model_4)**: no image API is available, so Claude draws a self‑contained
  512×512 SVG. Output is validated: one `<svg>` is extracted, and scripts, event handlers,
  `foreignObject` and external references are stripped. `xmlns` and `viewBox` are added if missing.
  Images are served with a restrictive CSP and shown through `<img>`.
- **One image per prompt**. Rendering runs in parallel, and each card fills in as its image arrives.
  Every card has a ↻ button to regenerate its image and Retry if rendering failed.
- **model_3 extract** is a single call over all prompts of a batch. The extraction constraint is
  enforced in code: only phrases that occur verbatim (case‑insensitive) in the prompt are kept,
  deduplicated, with at most 10 per prompt.
- **model_2 / model_5 / model_6** return `{prompts: string[]}`. Duplicates and empty strings are
  removed, and the list is cut to `count`. The settings are put into the prompt as text: exact count,
  verbal divergence level, target word count = 12 + 48·detail. The CLI has no temperature flag.
- **model_1** reads the image file with the Read tool. In process 5 it is told to focus on the
  selected keyword (r14 is in the preceding state).
- **tool execute (process 4)**: a deterministic keyword search over the local image library. The
  library holds every image rendered so far plus uploaded images, persisted in `data/library.json`.
  Scoring: exact keyword match +3, phrase found in prompt +2, plus the fraction of keyword tokens
  matched. The top 8 are returned, and the current image is excluded. Uploaded images become
  searchable once model_1 has described them. I chose a local library over web image search because
  web search would send user content to an external service.
- **Prompts**: each role has its own system prompt in `server/steps.js`, and each user prompt is
  built only from the representations in the preceding state.

## Interaction and layout
- Three columns. Left: start form (r1, optional r6), settings sliders (r2), and history of earlier
  current images. Centre: workspace with the current image (r11), prompt (r12), keyword chips (r13),
  reference grid (r15), the edit field (P6) and the new‑direction field (P7). Right: candidate
  batches, newest first, each labelled with its process number.
- Process 1 or 2 is chosen implicitly. If a reference image is attached, "Generate" runs process 2
  (model_1 first). Otherwise it runs process 1.
- Process 3 is "Select" on a card. The closing `[human select]` of processes 5 and 6 is "Use this"
  on a variant. It replaces the current image, and the previous one goes into History with a revert
  action. This is how earlier loop versions stay available.
- Process 5 starts as soon as a reference thumbnail is clicked; there is no extra confirm step.
- Generative output is always shown for review (cards) before it becomes current. Loading is shown
  per batch (stage text) and per card (spinner). Errors appear inline.
- **Deviation**: processes 2 and 7 end in a gallery with no select step, and the design connects
  only process 1 to process 3. I gave the cards of process 2 and process 7 batches the same "Select"
  button. Without it their output would be a dead end. The prompt text (r12) is read‑only, because
  the design never has a human modify it directly.
- Styling: neutral light theme, system font, one blue accent, rounded panels. No framework.

## Libraries and data
- Node 20, Express 4 (the only dependency), vanilla ES modules in the browser, `node:test` for tests.
- Session state (batches, current, history) lives in browser memory and is lost on reload. Only the
  image library persists on the server.

## Did the design remind me of a published system?
Not strongly. The flow is: an idea plus an optional image → several generated prompts →
keywords → images, then keyword‑level refinement using retrieved reference images. That loosely
reminded me of research tools for text‑to‑image prompt exploration and design ideation, such as
**GenQuery** (Son et al., CHI 2024: generative AI for designers' visual search, with query
concretization, image‑to‑text and image‑based query refinement), **Promptify** (Brade et al.,
UIST 2023) and **PromptCharm** (Wang et al., CHI 2024). I did not identify it as any one of them.

The following choices were influenced by that general knowledge rather than by the design:
- reading the whole system as a text‑to‑image prompt studio, with r3 as "prompts" and r4/r13 as
  "keywords";
- reading model_1 translate (visual → language) as image captioning, used to fold a reference
  image's look into a prompt;
- reading the process 4 tool step as image retrieval by keyword (from visual‑search tools). I then
  made it a local library search, for privacy and to avoid external dependencies;
- the focus instruction given to model_1 in process 5 ("describe the aspect related to the
  keyword").

Everything else (settings meaning, SVG rendering, validation, layout, history/revert) came from the
design's types and my own defaults, not from a specific system.
