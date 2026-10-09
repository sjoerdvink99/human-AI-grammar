# NOTES: decisions the design did not determine

## Stack and libraries
- **Backend:** Node 20 and Express 4. Express is the only runtime dependency. There is no database.
- **Frontend:** vanilla JavaScript with no framework and no build step. A small `h()` DOM helper re-renders whole panels on structural changes. Text edits update state in place, so inputs keep focus.
- **Tests:** `node:test`, plus `jsdom@24` for one UI smoke test. Version 24 because jsdom 25+ needs a newer Node than v20.17. `scripts/e2e.mjs` walks the whole process against the real model.
- **Persistence:** the whole session, including the screenshot as a data URL, lives in `localStorage`. Export and import work as a JSON file.

## Model provider and roles
- Every model call goes through `callModel({role, prompt, schema, image})` in `server/llm.mjs`. It spawns `claude -p … --output-format json --json-schema <schema> --append-system-prompt <role prompt>` with `CLAUDECODE` deleted from the environment, and reads `structured_output`. If that is missing, it falls back to the first JSON object in `result`.
- **Image input:** the CLI has no image flag. The data URL is written to `.tmp/screenshot-<hash>.png`, the model gets `--tools Read --add-dir .tmp`, and the prompt starts by telling it to Read that path. Calls without an image run with `--tools ""`.
- **model_1** (vision-language model, per the design) has a system prompt about precise perception and percentage bounding boxes.
- **model_2:** the design's actor list is cut off ("model_2 = ."). I treated model_2 as a separate evaluator configuration with its own system prompt. By default it uses the same CLI model, and `MODEL_2` can override that. Every model_2 state contains `screenshot_1`, so model_2 also gets the image.
- The timeout is 5 minutes per call. Calls are not streamed; the card shows a spinner with "The model is working…" text instead.

## Data formats (record fields)
- `sections`: `{id, name, description, bbox}`. `components`: `{id, section_id, name, type, bbox}`, where `type` is one of 13 fixed values. **Bounding boxes (`bbox`) are my addition.** They are x/y/w/h in percent of the image and let me draw the structure on the screenshot and let the designer correct it by dragging. The design only says "sections" and "components".
- `component_analyses`: `{component_id, component_name, section_id, visual, functional}`. Name and section are copied in because after step 7 the state no longer contains `sections_2` or `components_2`, so later steps need the names to travel with the analyses.
- `section_analyses`: `{section_id, section_name, role, summary}`.
- `guidelines`: `{id, title, description, source: default|priority|both}`. Default heuristics keep their ids H1–H10; priority-derived guidelines get P1…
- Gaps: `{id (sg…/cg…), section_id|component_id, guideline_ids[], problem, severity: low|medium|high}`.
- `root_causes`: `{id (rc…), cause, gap_ids[]}`.
- `critiques`: `{id, title, problem, root_cause, affected[], guidelines[], severity, fix}`. The final state holds only critiques, so root-cause and guideline references are resolved into text and each critique stands alone.
- **Default guidelines:** Nielsen's 10 usability heuristics. The design only says "standard usability heuristics".

## Validation (enforced where each representation is produced)
- Every validator lives in `server/schemas.mjs`. It drops items with missing fields, makes ids unique, normalizes bounding boxes (fractions become percent, values are clamped), and checks references: a component's section exists, an analysis's component exists, a gap's target and guidelines exist, and a root cause's gaps exist. It warns about components without an analysis and gaps without a root cause.
- Dropped items appear as warnings on the step card. An empty result is an error, except for gaps, where finding no gaps is valid.

## Model prompts
- There is one prompt per operation in `server/prompts.mjs`. Each is built only from the representations in that step's preceding state.
- Each prompt is labelled with its stage (PERCEPTION step n, COMPREHENSION, PROJECTION step n). Analysis prompts say to describe and not judge; evaluation prompts say to report only problems visible in the screenshot or analyses.
- The component-gap prompt receives the reviewed section gaps and is told not to repeat them. This uses `section_gaps_2`, which the design puts in that state.
- The critique prompt asks for one critique per root cause, with a concrete, implementable fix.

## Interaction and layout
- There are two panes. On the left: the screenshot and task inputs, then the screenshot with section boxes (solid orange) and component boxes (dashed green), with a toggle to show components. On the right: a scrolling pipeline of cards grouped under Perception / Comprehension / Projection headers. The top bar shows progress for each stage.
- Each card shows the grammar operation it implements, a status badge (waiting / ready / running / done / stale), a run or regenerate button, warnings, and an editor.
- **Human modify** steps are inline editable lists with add and delete. Sections and components can also be redrawn on the screenshot with the ⬚ button followed by a drag. Hovering a row highlights its box; clicking a box selects and scrolls to its row.
- **Versions:** the model output (`*_v1`) is kept beside the designer's edits (`*_2`), with a "Reset to model output" button and an "edited by designer" marker.
- **Staleness:** editing or regenerating a step marks the later steps that have results as *stale*. Nothing is deleted. Each stale step can be regenerated or kept with the Keep button. Regenerating a step that has results asks for confirmation.
- **Guideline loop:** the priorities textarea and a collapsible list of the default heuristics come first, then "Compose guidelines". After that, a revision-notes box with "Revise guidelines" / "Revise again". Every round goes into `guideline_history`, and earlier rounds can be viewed and restored. The loop ends when the designer clicks "Evaluate sections" on the next card; there is no separate approve button.
- Guidelines are not edited directly: the design changes them only through `guideline_notes` and `[model_2 modify]`. The designer can also recompose them from edited priorities.
- **Root causes → critiques:** the design has two model steps with no human step between them, so one button runs both in sequence. Root causes are shown read-only because no human step modifies them.
- **Final critique:** editable cards with a left border coloured by severity, exportable as Markdown (sorted by severity) or JSON.
- I added a bundled sample screenshot (a synthetic checkout screen drawn with PIL, with deliberate flaws: low-contrast "Pay now", a missing icon glyph, tiny terms text) and the task "Review the order and pay for it".

## Verification
- `npm test` passes 8 tests: validators, prompts, and a jsdom render of every card, including the stale propagation.
- `scripts/e2e.mjs` ran all 10 model endpoints against the real CLI (about 3.5 minutes in total). On the sample it produced 6 sections, 20 components, 13 guidelines after one revision round (H10 removed and a price-transparency guideline added, as the notes asked), 15 section gaps, 5 component gaps, 8 root causes, and 8 critiques.
- I did not test the UI in a real browser, because none was available for automation. It was checked with jsdom only.

## Did the design remind me of a published system?
Yes, in part. The Perception → Comprehension → Projection staging follows Endsley's three levels of situation awareness. Splitting a UI screenshot into sections and components, then having an LLM do heuristic evaluation with editable intermediate results, reminded me of recent HCI research on LLM-assisted UI critique and heuristic evaluation, such as work on LLM-generated UI design feedback (e.g., Duan et al.'s Figma-plugin heuristic evaluation, and UICrit-style critique datasets). It did not match any single paper I can name with confidence as *this* system.

Choices that came from that background knowledge rather than from the design:
- Using **Nielsen's 10 heuristics** as the "standard usability heuristics" (common practice in that literature).
- Adding **bounding boxes** and an overlay for sections and components (UI-understanding and critique work usually grounds feedback in screen regions).
- Asking for a **severity** on gaps and critiques (from heuristic-evaluation practice).
- Describing each component as separate **visual** and **functional** characteristics, following the design's description wording, and prompting with "describe, don't judge" at the perception stages (from the situation-awareness framing).
