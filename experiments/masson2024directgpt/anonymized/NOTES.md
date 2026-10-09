# NOTES: decisions the design did not determine

`design.json` gives only nine expressions with anonymous identifiers (`r1` … `r21`). It has no goal, no description of the system or of any process, no descriptions of the representations, and no references or images. Everything below the level of "which steps exist, in what order, with which role and medium" was my choice.

## What the system is for
- **Overall purpose.** I read processes 1–5 and 6–9 as two separate tracks with no connection between them, and made them two modes of one app: **Write** (a text document) and **Draw** (a drawing).
- **r2 (artifact language).** A Markdown document of any kind (essay, note, post), shown as prose with styled headings.
- **r12 / r13 (artifact formal / visual).** I made r12 **SVG source code** and r13 its rendering in the browser. SVG fits "formal code that a tool translates into a visual", and the elements are geometric, so regions marked on the rendering (spatial selections) map back to the code.
- **r3 vs r8\*.** r3 is one selected passage, held as `{start, end, text}` character offsets. r8\* is a list of such passages. I also snap selections to whole words, which the design does not ask for.
- **r14\* / r18\* (selection spatial).** Rectangles in SVG viewBox coordinates, drawn by dragging on an overlay. When the edit is sent, the client also records which SVG elements each rectangle overlaps (by id) and passes that to the compose step.
- **The difference between processes 2, 3 and 4.**
  - Process 2: select one passage, then give an instruction. The model rewrites **only that passage**, and a tool splices it back in.
  - Process 3: give the instruction first, then select several passages. The model returns the **whole document**, with changes focused on those passages.
  - Process 4: an instruction for the whole document, with no selection.
- **Process 5, two `[tool modify]` steps.** The design does not say what these do. I chose a "Finalize" button that runs two passes:
  1. `cleanupText`: trailing spaces, repeated spaces and blank lines, curly quotes, em dashes, ellipses.
  2. `numberHeadings`: numbers Markdown headings hierarchically (1, 1.1, …), leaves a single top-level title unnumbered, and can be run again safely.
- **Process 6, `[tool modify]` r12_1 → r12_2.** `sanitizeSvg`: pulls the `<svg>` out of the model's reply; removes scripts, `foreignObject`, event handlers and external links; adds the namespace and a viewBox; drops fixed width and height; gives every shape an id.
- **Processes 7 and 8.** They differ only in order (select then specify, or specify then select). Both use one panel, where you can fill in the instruction before or after marking regions. The design keeps r17 after process 8, so the app stores the last instruction for process 9.
- **Process 9, `[tool translate]` r17 → r20.** I read this as "repeat the previous edit on new regions". A deterministic template turns r17 into r20 ("Make the same kind of change as the previous edit, now in the newly marked regions. Previous instruction: …"). The user then marks new regions (r18_2), and the edit runs as before.
- **Sanitizing after edits.** I also run `sanitizeSvg` after each model edit in processes 7–9, which the design does not show there. It validates the output and keeps the inline rendering safe, and I count it as part of the `[tool translate]` render step. If a reply contains no valid `<svg>`, the server retries once.
- **What happens to r13.** The rendering (r13) is never sent to the model; only the code and the region coordinates are. This follows the design, which drops r13 from the state that goes into compose.

## Interaction details
- **Layout.** A tab bar (Write / Draw). The artifact sits in the centre. A 380 px side panel on the right holds one collapsible card per process, numbered in process order, plus "Versions" and "Last prompt sent to the model".
- **Process 2 review.** The proposed replacement r6 appears as a before/after pair with **Accept / Try again / Discard**. Nothing is spliced in until you press Accept, which is my handling of the `~` (generative) step.
- **Processes 3 and 4.** Their results are committed straight away as a new version, without a review step; you go back by restoring an earlier version. The design has no human step after them.
- **Versions.** Every change to r2 or r12 adds a version labelled `r2_n` / `r12_n` with the operation that made it. You can view earlier versions read-only and restore one, which adds it as a new version. Drawing versions appear as a thumbnail grid. Numbers keep counting past the design's r2_6 / r12_5, because the processes can repeat.
- **Feedback while working.** A spinner and status text in the top bar, all buttons disabled while a request runs, a "busy" layer over the drawing, and errors shown in red in the status area.
- **Selection display.** The current passage (r3) is highlighted in yellow. Focus passages (r8) are highlighted in green with a number badge. Regions are dashed blue rectangles with a number and a × to delete them.
- **Extras.** A "Download .md" button and a syntax-highlighted, read-only SVG code view.

## Data formats and persistence
- **Requests.** JSON POST endpoints, one per model step (see README). Field names use the design's identifiers (`r1`, `r2`, `r3`, …).
- **Saved state.** Kept in the browser only (`localStorage`, key `system-x-state-v1`). There is no server-side database.

## Model prompts
- **Two system prompts** (server/prompts.js): one for text ("output only the requested text, Markdown, no commentary") and one for SVG ("one self-contained SVG, no scripts or external resources, use a viewBox and meaningful ids").
- **One prompt per operation.**
  - In server/prompts.js: `generateTextPrompt` (P1), `globalEditPrompt` (P4), `generateSvgPrompt` (P6, asks for viewBox 0 0 800 600).
  - In shared/tools.js, as deterministic compose tools: `composeSpanPrompt` (r5), `composeMultiSpanPrompt` (r9), `composeRegionPrompt` (r16/r19/r21).
  - All of them use XML-style tags to separate the document, the selection and the instruction.
- **Checks on model output.** Text replies must be non-empty, and code fences are stripped. SVG replies must contain an `<svg>` element and are sanitized.

## Libraries and stack
- **Backend.** Node 20 with Express 4, which is the only runtime dependency.
- **Frontend.** Plain HTML, CSS and ES-module JavaScript, with no build step. `shared/tools.js` is used by both the server and the browser.
- **Tests.** `node:test` covers the deterministic tools.
- **Model provider.** `server/model.js` `callModel({system, prompt})` spawns `claude -p --output-format json --system-prompt … --tools "" --no-session-persistence`. It runs from the OS temp directory with `CLAUDECODE` removed from the environment, and reads the `result` field.

## Verification done
- `npm test`: 8 of 8 tests pass. `npm run check` passes.
- **Backend.** Every endpoint was called against the real CLI: generate, rewrite-span, edit-spans, global-edit, finalize, draw generate and draw edit.
- **Browser (headless Chromium via Playwright).** One pass through all nine processes: generate text → select and rewrite a passage → accept → add a focus passage → finalize (r2_4 = numbered headings) → generate a drawing → drag a region → edit → repeat the edit on a new region. All steps were reachable and worked, with no console errors.
- **Not covered by that pass.** Process 3's Apply and process 4 were exercised through the API, not by clicking in the browser.

## Did the design remind me of a published system?
Yes, partly. The Draw track reminded me of **DirectGPT** (Masson et al., CHI 2024, "DirectGPT: A Direct Manipulation Interface to Interact with Large Language Models"). In that system the user selects objects directly in a text or an SVG drawing, gives a prompt that the system combines with the selection, and gets the edited code back. Prompts can also be kept and re-applied to new selections, like toolbar commands. The text processes with selections also resemble that paper's text-editing tasks, and more generally writing assistants with "rewrite selection" (e.g. Wordcraft).

Choices influenced by that knowledge rather than by the design:
- **SVG for r12/r13.** The design says only formal + visual. DirectGPT used SVG drawings, and that made SVG the obvious choice.
- **Process 9 as "reuse the previous instruction on a new selection".** The structure (a tool translates r17 into r20, followed by a new selection r18_2) suggests it on its own. My memory of DirectGPT's reusable prompts made me more confident in that reading.
- **Telling the model which elements a region overlaps.** This was influenced by DirectGPT combining the selected objects with the prompt.

These choices did not come from DirectGPT; they are my own guesses:
- the meaning of process 5 (clean-up and heading numbering)
- the preview/accept step for span rewrites
- the version history
- the layout and visual style
- the exact prompts

I did not look up the original system; all of the above is from memory.
