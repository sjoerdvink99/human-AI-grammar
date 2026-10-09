# NOTES — decisions the design did not determine

`design.json` gives five process expressions and nothing else: no goal, no system or process
descriptions, no representation descriptions, no references, no images, and every identifier is
anonymous (`r1` … `r20`). Everything below beyond the step structure is my choice.

## 1. Meaning of the representations (biggest open decision)

| id | design type | what I made it |
|---|---|---|
| r1 | artifact language | the **story text**, shared by all processes; paragraphs separated by blank lines |
| r2 | artifact graph | a **scene graph**: nodes = scenes (title + paragraph range of r1 + illustration id + caption), links = "then" edges |
| r3* | artifact visual | the project's **illustrations** gallery |
| r4 | selection categorical | the **selected scene id** |
| r5 | artifact language | the selected scene's **passage** (its paragraphs of r1) |
| r6 | artifact visual | the selected scene's **illustration** |
| r7 | artifact language | a picture-book **caption** linking passage and picture (stored on the scene) |
| r8 | instruction language | a **writing request** to the assistant |
| r9 | artifact language | the **generated text** (shown separately, copyable; not merged into r1 because the design has no step that changes r1) |
| r10 | instruction record | **art direction**: style, mood, palette, character profiles (name + appearance) |
| r11 | artifact visual | the **current illustration** of the scene being edited (blank canvas if none) |
| r12 | instruction record | the **focus**: character profiles picked from r10's cast |
| r13 | instruction language | the user's **edit request** |
| r14* | artifact language | **story passages matched** to the request (must be verbatim from r1) |
| r15 | instruction language | an **expanded**, detailed illustration prompt |
| r16 | instruction language | a **refined** prompt made consistent with r10/r12 and concise |
| r17 | selection categorical | **edit mode**: subtle / moderate / reimagine |
| r18 | instruction record | **render request** `{baseSvg, prompt, style, palette, mode, variantCount}` |
| r19* | artifact visual | **image variants** |
| r20 | artifact visual | the **chosen variant** |

Reasoning: language + graph + visual collection, a "match → expand → modify" prompt pipeline, and a second
model that *modifies* a visual into a collection of variants read most naturally as a text-to-image editing
pipeline grounded in a story. Other readings (e.g. a knowledge-graph/chart tool) were possible.

## 2. Model steps and provider

- All model steps go through `callModel()` in `server/llm.ts`, which spawns `claude -p --output-format json --tools "" --no-session-persistence --system-prompt …` with `CLAUDECODE` removed; prompt via stdin; reads the `result` field.
- **model_1** = language configuration; **model_2** = "illustrator" configuration (different system prompt; optional separate `--model` via `MODEL_2`).
- **No image model is available**, so the visual medium is **SVG** written by model_2. Variants are N parallel calls (default 3, max 4), each told it is variant k of N to encourage diversity. Partial failures are tolerated if at least one variant succeeds.
- Every model output is JSON validated with zod; one automatic retry with the validation error appended.
- `match` is treated as non-generative (as in the design): returned passages are **filtered in code** to those that occur verbatim (whitespace/case-normalised) in r1, max 6, deduplicated.
- SVG output is sanitised (scripts, `foreignObject`, event handlers, external hrefs removed) and rendered only via `<img src="data:…">`.
- Prompts (in `server/processes.ts`) are built only from the representations in the preceding state, e.g. `refinePrompt` gets r15 + r12 + r10 + r11 + r1 but not r13/r14; `realignPrompt` gets r16_2 + r12 + r10; the caption gets only r5 + r6. The prompt wording, word limits (expand 80–160 words, refine 40–90), and SVG constraints (400×300 viewBox, <12k chars, basic shapes only) are my choices.
- Timeouts: 180 s (model_1), 300 s (model_2).

## 3. Triggers and process wiring

- P1: clicking a scene runs tool_1 select immediately; the caption is generated on a button press ("Generate caption" / "Regenerate"), not automatically on every click, to avoid a model call per click.
- P2: button press; earlier outputs kept in a list, newest first, with Regenerate.
- P3: one "Draft prompt" button chains match → expand → refine with a per-step progress list. Choosing the edit mode and pressing "Render variants" runs compose → render.
- P3 loop (`[human modify]` back to the r13 state): "Revise request" starts a new round with the same r11 and r12 and the previous request pre-filled for editing. All rounds are kept and listed per scene for comparison.
- P4: editing the prompt textarea creates r16_2; "Re-align my edit" runs model_1 modify and appends a new r16 version. Versions are listed and any older one can be loaded back into the editor. Rendering is disabled while an un-realigned edit is pending (so r18 always composes a model-refined r16, as in the design).
- P5: click a variant to select it; "Use for <scene>" commits r20 — it is added to the illustrations (r3*) and becomes the scene's illustration, which is how P5 feeds back into P1 and into the next P3 round's r11. This write-back is my addition; the design doesn't say what happens to r20.
- r1, r2 and r10 need to exist before the processes start; the design has no steps creating them. I provide a seed demo project and plain editing UI for them (story textarea, add/delete/rename scenes and paragraph ranges, art-direction form). These are setup affordances, not design steps.

## 4. Layout, styling, interaction

- Two columns: left = story editor + writing assistant (r1 always visible, since it is in every state); right = tabs **Storyboard** (P1), **Illustration studio** (P3–P5), **Art direction** (r10).
- Scene graph: hand-rolled SVG node-link view, layered left-to-right by longest path, nodes show illustration thumbnails.
- Studio: current illustration left, numbered steps (1 focus, 2 request, 3 prompt, 4 mode, 5 pick) right/below; matched passages and expanded prompt in a collapsible section; render request shown as JSON in a collapsible.
- Warm paper-like palette, serif for story text, sans for UI; no UI library.

## 5. Data formats, persistence, libraries

- Stack: Node 20, Express 5, TypeScript via `tsx`; React 19 + Vite; zod for validation; Vitest for tests; `concurrently` for dev.
- Persistence: whole project as one JSON file `data/project.json`, autosaved from the client (600 ms debounce). No auth, single user.
- Scene ↔ text mapping by paragraph index range (simple, but shifts if paragraphs are inserted above a scene).
- IDs: client-generated `prefix-time-random`.

## 6. Verification performed

- `npm run typecheck` clean; `npm test` 6/6 (tool_1 select, tool_2 compose, SVG sanitising, JSON extraction).
- Every endpoint called against the real Claude CLI (select 0 s, caption ~5 s, match ~4 s, expand ~7 s, refine ~11 s, realign ~10 s, render 2 variants ~35 s).
- Headless-browser walkthrough: select scene → passage; studio → focus → request → draft prompt → render 3 variants → pick → "Use for scene" → "Revise request" pre-fills r13. No console errors. Screenshots in `docs/`.
- Not exercised in the browser walkthrough (exercised via API only): caption button, writing assistant, re-align button.

## 7. Did the design remind me of a specific published system?

Not confidently. The anonymised structure did not point to one paper I can name with certainty.
It loosely resembled the family of HCI systems that combine an LLM and a text-to-image model for
**visual storytelling / storyboarding** (for example ID.8, a visual-story co-creation tool with a story
script, storyboard and image generation), and generic "prompt expansion / prompt refinement for
diffusion models" pipelines. I did not recall specific features of such a system that map onto r1–r20.

Choices that came from that general background knowledge rather than from the design:
- interpreting the whole system as story illustration (story text + scene graph + illustrations);
- r10 as art direction with **character profiles** and r12 as selected characters, and the "consistency" instruction in the refine/realign prompts (character consistency is a common concern in that genre);
- r17 as an edit-strength setting (subtle/moderate/reimagine), modelled on img2img "strength";
- r7 as a picture-book caption.

Everything else (the step order, which steps are human/model/tool, which representations each prompt sees,
the loops, collections and version keeping) follows the expressions in `design.json`.
