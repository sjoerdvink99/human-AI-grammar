# NOTES — decisions the design did not determine

`design.json` gives only the structure of three processes: identifiers `r1`…`r16`, their roles and
media, and actors and operations. It has no goal, no descriptions, no representation descriptions,
no references and no images. So everything below the level of "which step follows which" is my choice.

## 1. What the system is for (biggest inference)

| Open question | Choice |
| --- | --- |
| Domain / goal | Turn learning material into an illustrated children's storybook that teaches one concept. |
| r1 (artifact language) | Learning material pasted by the user (at least 50 characters, cut off at 30k). |
| r2 (artifact record) | `{topic, concepts:[{id,name,explanation}]}`, 3–8 concepts. |
| r3 (selection categorical) | The id of **one** concept from r2. The fixed set is the extracted concepts. |
| r4 (artifact record) | Story plan `{title, audienceAge 3–12, learningGoal, setting, characters[], beats[{id,summary}]}`, 2–10 beats. |
| r5 (instruction language) | Writer prompt composed from the plan by a template. Shown read-only in a collapsible block. |
| r6 (artifact language) | Story prose. |
| r7 (selection language)* | For each plan beat, sentences quoted verbatim from the story. Quotes not found in the story are dropped in code, so every selection really points into r6. |
| r8 (artifact visual) | "Alignment view": an SVG strip chart showing where in the story each beat appears (✓/✗ per beat), plus the story with color-coded highlighted spans and a legend you can hover or click. |
| r9 (artifact record) | Visual design `{artStyle, palette[hex], characters[{name,appearance}], settings[{name,look}]}`. |
| r10 (instruction language)* | One image prompt per character and per setting. |
| r11 / r12 (artifact visual)* | r11 = character reference images; r12 = setting/background images. Splitting the two collections this way is my interpretation. |
| r13 (artifact record)* | Pages `{page, text, scene, characters[], setting}`, 5–10 pages. Character and setting names are checked against r9. |
| r14 (instruction language)* | One illustration prompt per page, including each visible character's appearance text so characters look the same across pages. |
| r15 (artifact visual)* | One illustration per page. |
| r16 (artifact multimodal) | A standalone HTML storybook with text and inline images. Shown in a sandboxed iframe and downloadable. |

## 2. Models and prompts

- The provider is the local Claude Code CLI: `claude -p --output-format json --model <m> --tools "" --no-session-persistence --system-prompt <role prompt>`.
  The prompt is sent on stdin, the environment has no `CLAUDECODE`, and cwd is the OS temp dir. Everything is behind `callModel()` in `server/provider.js`.
- model_1 = `sonnet` (extract, plan, story, visual design, pages). model_2 = `haiku`, with a strict
  "copy quotes, never paraphrase" prompt, because *match* is not generative and the
  quotes are checked in code. model_3 = `sonnet` acting as an **SVG illustrator**: no image API
  was available, so the "image generator" writes SVG code. The SVG is cleaned (no scripts, event
  handlers, foreignObject, or external hrefs) and shown through `<img>`/data URIs, so it cannot run code.
- Each model step has its own system prompt and a JSON shape in the user prompt (`server/steps.js`).
  The output is parsed with `parseJsonOutput` and validated (`server/schemas.js`). On invalid output the call is retried once, with the validation error added to the prompt.
- Each prompt is built only from the representations in the state before that step. One judgement call:
  for P3.1, the r11/r12 images reach model_1 only as the list of character and setting names that have
  finished art, not as the SVG source.
- Image calls run 3 at a time. Timeouts: 240 s for model_1, 120 s for model_2, 300 s for model_3.

## 3. Triggers and interaction (no process descriptions were given)

- Process 1: the "Find concepts" button extracts concepts. Concept cards are toggle buttons (single select). "Plan a story" generates the plan.
  The plan is an editable form (add or remove beats). "Write the story →" commits edits (r4_1→r4_2), composes r5,
  generates r6, then runs the match and the alignment view automatically.
- Human modify of r6: a "Read with highlights / Edit text" toggle. "Save edits & re-check" creates a new
  story version and re-runs match → translate. The old alignment view is hidden as soon as the text changes,
  because r8 belongs to the earlier version. Edits can be repeated as often as needed. Each round's version
  number is shown (`r6_2`, `r6_3`…), but old versions are not kept, since no step compares them.
- "Rewrite from plan" regenerates the story (the `~` regeneration affordance), after a confirmation.
- Process 2 starts from "Continue to illustrations →". It generates r9, then draws all assets in one go.
  The design form plus "Save & redraw" is the human modify of r9, and it redraws every asset. A per-image "Redraw"
  button regenerates one image from its unchanged prompt. This is regeneration under `~`, not a new step.
- Process 3 starts from "Make the storybook →" and runs all four steps without stopping, because the design has no human step there.
  A progress pipeline shows r13 → r14 → r15 → r16. "Make again" re-runs it.
- Editing the visual design clears any book made earlier, because r13–r16 depend on it.

## 4. Stack, layout, styling, data

- Node 20 + Express 4 (the only dependency). Vanilla ES-module frontend with no build step. Tests use `node --test`.
  No type checker: the project is plain JS, and `npm run check` is a syntax check only.
- Backend is stateless. Project state lives in the browser's `localStorage` (key `storybook-studio-v1`), and "New project" resets it.
- Layout: a sticky header with four tabs. The Material & plan tab puts the material and concepts on the left and the plan on the right. The Story tab puts the story on the left and the alignment view on the right. The Characters & places tab puts the design form on the left and two galleries on the right. The Storybook tab has the pipeline and an iframe.
- Style: warm paper background, terracotta accent, Georgia serif for story text, and a system sans
  font for the UI. Small grey `rN` tags next to headings make each design identifier traceable in the UI.
  A non-blocking "busy" pill at the bottom shows progress and disables controls during a call. A toast shows errors.
- Image sizes: characters 400×500, settings and pages 800×600 (SVG viewBox).

## 5. Verification done

- `npm test`: 8 tests pass. They cover JSON parsing, the validators, verbatim-quote enforcement, SVG cleaning,
  all three compose tools, and the alignment renderer. `npm run check` passes.
- An end-to-end run through every API endpoint used the real CLI on a photosynthesis passage. Results: extract 5 s, plan 10 s,
  story 16 s, match 18 s (6 of 7 beats found), re-match after edit 12 s, visual design 15 s, 3 assets 24 s,
  10 pages 17 s, 2 page images 34 s, and the book was composed. Every transformation is reachable.
- The browser UI was **not** driven in a real browser in this session (no headless browser available).
  Its logic was reviewed by reading the code, and one bug (`form.title` shadowing) was fixed.

## 6. Did the design remind me of a published system?

Not of one specific system I can name with confidence. The shape (source text → concepts → pick one
→ story plan → story → check the story against the plan → character and scene design → page
illustrations → assembled book) reminded me of a family of HCI research tools for making
**educational picture books or storybooks with LLMs and text-to-image models**. These include several CHI/IDC-style
systems for parents or teachers that turn learning content into illustrated stories, and storyboard tools that
first make consistent character sheets and then page or scene images. I can't attribute it to a particular paper.

Choices that came from that general knowledge rather than from the design:
- The whole educational-storybook framing (r1 = learning material, r2 = concepts, r3 = the target concept).
- Reading `model_2 match` as checking whether the story covers the plan, so r8 is a coverage or alignment
  visualization. Matching against plan *beats* is my own refinement.
- Reading r11/r12 as character sheets versus scene/background images, and the idea of carrying character
  appearance into each page prompt for consistency. Both are common patterns in story-visualization systems.
- Reading r16 (multimodal) as a page-by-page book that mixes text and images.

Choices driven by the environment rather than by any system: SVG as the image medium, the Claude CLI
as every model, and localStorage persistence.
