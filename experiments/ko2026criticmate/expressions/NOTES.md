# NOTES — decisions the design did not determine

The design gives one process expression and nothing else: no goal, no description, no representation descriptions, no
references, no images. Everything below other than which steps exist, who performs them, and which representations each
state contains is my own choice.

## Interpretation of the domain
- **What the system is for.** From the identifiers (screenshot, task, sections, components, guidelines, priorities, gaps,
  root causes, critiques) I read it as a tool that critiques a UI screenshot against design guidelines for a given user task.
- **`screenshot_1`** = an uploaded image of a UI (PNG/JPEG/WebP). **`task_1`** = free text saying what the end user wants to do.
- **`default_guidelines_1`** = 12 general UI guidelines I wrote (`lib/defaultGuidelines.mjs`): status visibility, user
  language, consistency, hierarchy, affordances, error prevention, recognition over recall, clutter, alignment/grouping,
  contrast, target size, efficient task path. They are fixed in the server and not editable by the user.
- **Sections vs components.** Sections are major screen regions (3–8); components are individual widgets inside a section.
  Both carry a bounding box so the human can change them on the screenshot.
- **Gaps** = shortfalls of a section or component against a tailored guideline. **Root causes** = underlying causes that
  explain several gaps. **Critiques** = final, self-contained, actionable feedback items.
- **model_1 vs model_2.** model_1 is a neutral "UI analyst" (describes, does not judge); model_2 is a "UX design critic". They
  have separate system prompts and can use separate models (`MODEL_1`, `MODEL_2` env). By default both use the CLI's default model.

## Data formats (record fields)
- bbox: `{x, y, w, h}` as **percentages** of image width and height, clamped server-side to the image bounds.
- sections: `{id, name, description, bbox}`; components: `{id, section_id, name, type, description, bbox}`.
- component_analyses: `{component_id, component_name, section_id, type, bbox, function, task_relevance (low|medium|high), observations}`.
  Name, section and bbox are copied in by code, because `components_2` drops out of the state after section analyses are
  composed. This keeps the later steps (which see only analyses) able to refer to components and draw them.
- section_analyses: `{section_id, section_name, bbox, component_ids, purpose, summary, layout_notes}`.
- guidelines: `{id, title, description, rationale, priority, derived_from[]}`.
- section_gaps: `{id, section_id, section_name, guideline_id, title, description, evidence, severity}`;
  component_gaps add `component_id, component_name, related_section_gap_ids[]`.
- root_causes: `{id, title, explanation, gap_ids[]}`.
- critiques: `{id, title, location, problem, guideline, severity, suggestion}`. Location and guideline are plain text so each
  critique makes sense on its own, because the final state contains only critiques.
- Severity/priority scale: low | medium | high.

## Validation of generative output
- The CLI's `--json-schema` gives structured output. If it is missing, the code falls back to extracting JSON from the text.
- Server-side checks after every model step: unique ids; references (section_id, component_id, guideline_id, gap ids) must
  point to existing items, otherwise they are fixed or dropped; every component or section gets exactly one analysis;
  enum values are normalised; empty titles are dropped; boxes are clamped.
- Each step receives exactly the representations of its preceding state (`STEP_INPUTS` in `server.mjs`). The server
  injects `default_guidelines` and resolves the screenshot path itself, so the client cannot add other context.

## Model prompts
- One prompt per operation, in `lib/steps.mjs`. Each states the user task, dumps the input representations as JSON, and
  says what to produce and at what granularity (e.g. 3–8 sections, 2–8 components per section, 5–10 guidelines, 4–12 critiques).
- extractSections receives the default guidelines because they are in its preceding state. The prompt tells the model to use
  them only to choose a useful granularity.
- modifyGuidelines is told to leave guidelines that the notes do not mention unchanged.
- generateCritiques asks for critiques ordered by importance, each with a suggestion aimed at the root cause.
- The screenshot is passed as a file path. The CLI may use only the `Read` tool, only on the uploads directory (`--tools Read --add-dir`).

## Provider / runtime
- `callModel()` in `lib/model.mjs` is the single swap point. It runs `claude -p --output-format json --json-schema … --system-prompt …`
  with the prompt on stdin, `CLAUDECODE` removed from the environment, and a 6-minute timeout.
- A `mock` provider (`MODEL_PROVIDER=mock`) returns canned outputs for tests and offline UI work.

## Libraries / stack
- Node ≥ 18 with no npm dependencies (`node:http`). Vanilla JS frontend, no build step, SVG overlay for boxes.
- Tests: `node --test` with the mock provider. The end-to-end browser walkthrough used Playwright installed outside the repo
  and is not part of the project.
- Persistence: browser localStorage for the session; screenshots are saved on disk at `data/uploads/<sha>.ext`.

## Layout, styling, interaction
- The screenshot is on the left with box overlays; the stage panel is on the right; a horizontal stepper at the top shows
  the 10 stages (states) and which actor works in each.
- Human `modify` steps use card editors (inline inputs and textareas, severity/guideline/section dropdowns, add and delete).
  Section and component boxes can be moved, resized from a corner handle, or redrawn ("Box" button, then drag).
  Hovering or selecting a card highlights its box, and clicking a box selects its card. In the gap stages, hovering a gap
  highlights the section or component it refers to.
- What each stage shows follows its state. After section analyses, the overlays come from the analyses, not from
  sections_2 or components_2. The final Critiques stage hides the screenshot because the final state contains only critiques.
- Root causes have no human step after them, so they appear read-only on the Component gaps page while the critiques are
  generated. One button runs compose root causes and then generate critiques.
- Guidelines are not directly editable, because the design has no human modify on guidelines. The human writes notes,
  and "Revise guidelines with notes" runs model_2 modify (the loop). Every round is kept, can be viewed, and can be restored.
  The loop ends when the user clicks "Evaluate sections".
- Priorities is a free-text field shown next to the default guidelines (read-only list).
- Every generative stage has "↻ Regenerate", which reruns with the same inputs and asks before overwriting edits. A
  floating busy indicator shows elapsed seconds, and errors appear as a dismissible banner.
- Clicking an earlier stage in the stepper goes back to it and discards later results, after a confirm.
- The final critiques can be sorted by severity and exported as Markdown or JSON.
- Styling: neutral grey and blue palette with system fonts. Severity is shown as a colored left border (red/orange/grey).

## Did the design remind me of a published system?
Partly. A pipeline that critiques a UI screenshot against guidelines for a task resembles the LLM-based UI-feedback work I
know from HCI research, e.g. Duan et al., "Generating Automatic Feedback on UI Mockups with Large Language Models"
(CHI 2024), a Figma plugin that checks a design against heuristics, and the UICrit critique dataset (Duan et al., UIST 2024).
I do not know a published system with exactly this hierarchy (sections → components → analyses → tailored guidelines →
section/component gaps → root causes → critiques), so I could not copy any specific system's realization of these steps.

Choices that came from that general knowledge rather than from the design:
- Default guidelines close to Nielsen-style usability heuristics plus visual-design and accessibility items (contrast,
  target size). The design only says "default guidelines".
- Critiques with location, violated guideline, severity, and a concrete suggestion, the usual shape of heuristic-evaluation findings.
- A three-level severity scale.
- Bounding boxes on the screenshot to show where a problem is, as in critique datasets that pair comments with regions.
