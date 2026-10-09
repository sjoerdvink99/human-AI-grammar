# NOTES — decisions the design did not determine

The design fixes the processes, identifiers, actors, and the representation descriptions. Everything below is my own choice.

## Stack and libraries
- **No dependencies.** Node 20 `http` server, plain HTML/CSS/ES modules, no build step, no framework. Tests use `node:test`. (I used Playwright only from a scratch directory outside the repo, for a manual walkthrough. It is not part of the project.)
- **Model provider.** The Claude Code CLI: `claude -p --output-format json`, prompt on stdin, `--system-prompt` per operation, `--tools ""` (pure text generation, no tool use), `--no-session-persistence`, `cwd` set to the OS temp dir, `CLAUDECODE` removed from the environment, 180 s timeout. The text is read from the JSON `result` field, and `is_error` is surfaced as an error. All of this sits in `callModel()` in `server/model.js`.
- **Where steps run.** Tool steps (compose, splice, delimiters, id assignment, sanitizing, abstraction into commands) run in the browser from a pure module (`public/lib/core.js`) that the Node tests also import. Model steps run on the server. The server receives `{op, prompt}`; the op selects the system prompt.
- **Persistence.** Documents and their histories are in memory only and are lost on reload. Commands are saved in `localStorage`. There is no file import or export.

## Layout and styling
- One page with two tabs: **Text & code** (processes 1–5) and **Vector image** (processes 6–9). Each tab has a toolbar on top, the artifact in the middle, and a prompt bar at the bottom.
- The text document is a full-width serif textarea, monospace in Code mode. A backdrop layer behind it highlights the active selection (blue) and referenced passages (orange).
- The image tab shows the canvas on the left and syntax-highlighted SVG code on the right (`formal` medium; it can be toggled off). Selected shapes get a dashed blue box. References get orange boxes or dots with their number.
- Neutral light theme, blue accent for selection, amber for references and commands.

## Interaction details
- **Routing instead of mode buttons.** Each tab has a single prompt bar. The operation is inferred from state and shown as a badge before sending:
  - Text: references in the prompt → P3; else an active selection → P2; else an empty document → P1; else → P4 (whole document).
  - Image: references → P8; else selected shapes → P7; else → P6 (draw a new image, which replaces the current one and stays undoable).
- **Text references** are added by dragging selected text from the document into the prompt (native HTML5 drag with a custom MIME type, so the text is copied rather than moved). As a fallback, a "⤵ Reference in prompt" button appears while a selection exists. Overlapping references are rejected. Typing in the document removes text references, because their offsets would go stale.
- **Image references** use pointer events. Dragging a shape inserts `shape #id`. Dragging empty canvas, or Alt-dragging anywhere, inserts a point in viewBox coordinates, clamped to the viewBox. A click (no movement) selects; Shift-click adds to the selection. Chips can be removed with ×.
  - Known limitation: if the model draws a full-canvas background rect, a drag on "empty" space references that rect. Use Alt to get a point instead.
- **Chips** are non-editable spans inside a contenteditable prompt, numbered in order. They are dropped at the caret position nearest the pointer.
- **Commands (P9).** Created automatically after every successful P8 prompt with at least one reference, and deduplicated by template. The name is the prompt with `‹1›, ‹2›…` placeholders. Clicking a command enters picking mode: the next N clicks on the canvas fill the slots (a shape if one was hit, otherwise a point; Alt = point). The command then runs immediately. Esc cancels. Commands can be deleted.
- **Undo/redo.** Linear history with branch truncation. Buttons plus Ctrl/Cmd-Z and Shift-Ctrl/Cmd-Z when focus is outside a text field (inside the textarea, native undo applies). Manual typing in the document is committed as a "Manual edit" version on blur or before any model call. I applied the same undo/redo mechanism to SVG, although the design shows P5 only for text, because the description says undo/redo applies to "modifications" in general.
- **Generative (~) handling.**
  - Spinner with elapsed seconds, and inputs locked while a call runs.
  - **Regenerate** reruns the last model step from the same input and replaces its result. It is disabled if the artifact changed since.
  - Validation: code fences are stripped. Leftover selection markers and ⟦Rn⟧ delimiters are removed. The selection's surrounding whitespace is preserved. SVG must contain `<svg>…</svg>`, is sanitized (scripts, `on*` handlers, `foreignObject`, and `javascript:` links removed), gets unique ids, and must parse in `DOMParser`. Otherwise nothing is committed and an error toast suggests Regenerate.
  - No separate accept/reject step: results commit directly, because the design has no human review step after the model steps; undo serves that role.
- After a successful P2, the selection moves to the replaced passage so the user can iterate on it. The prompt clears after every successful send.
- **Prose / Code toggle.** I chose this to cover "the same mechanism supports localized code editing". It only changes the generation prompt and the font. There is no code execution.

## Data formats
- Prompt segments: `[{type:'text',text} | {type:'ref',ref}]`. A ref is `{kind:'text',start,end,text}`, `{kind:'element',id,tag}`, or `{kind:'point',x,y}`. Commands store `{id,name,slots,template}`, where template refs are `{kind:'slot',index}`.
- Localized prompt: the full document with `<<<SELECTION>>>…<<<END SELECTION>>>` markers around the span, the span repeated, and the instruction. The model returns only the replacement, which the tool splices in by offsets.
- Referential prompt: the document with `⟦R1⟧…⟦/R1⟧` delimiters. Chips in the instruction become `[R1]`. The model returns the full document.
- SVG prompts: the full SVG code. Selected elements are listed as `#id`. References are written inline as `element #id (<tag>)` or `point (x, y)`.
- Id policy (`ensureUniqueIds`): keep existing unique ids. Give missing or duplicate ids to `rect, circle, ellipse, line, polyline, polygon, path, text, g, use, image` as `tag-n`. Add `viewBox` and `xmlns` to the root if missing.

## Model prompts
There is one system prompt per model operation (`OPERATIONS` in `server/model.js`): `generate_text`, `modify_text_local`, `modify_text_referential`, `modify_text_global`, `generate_svg`, and `modify_svg` (shared by P7, P8, and P9, since they are the same `[model modify]` on svg). All of them demand raw output with no commentary and no fences. The SVG prompts ask for `viewBox="0 0 400 400"`, simple separate shapes with short descriptive ids, unchanged ids for existing elements, and no scripts. The user-prompt templates are the `compose*` functions in `core.js`.

## Verification performed
- `npm test`: 11 unit tests over the tool steps pass.
- A script ran every model op through the server against the real CLI (P1–P4, P6–P9), and all produced the expected changes.
- A headless-browser walkthrough exercised the UI for all nine processes with no console errors: generate, rewrite the selection, reference via chip, global future tense, undo/redo, draw, select and apply a gradient, drag a shape plus a point into the prompt, command saved, command reused with two new clicks.
- I did not test native text-drag from the textarea with a real mouse in headless mode. I tested its handlers with synthetic DragEvents.

## Did the design remind me of a published system?
Yes. The combination strongly resembles **DirectGPT** (Masson, Malacria, Casiez & Vogel, CHI 2024, "DirectGPT: A Direct Manipulation Interface to Interact with Large Language Models"). Its features match this design: text, code, and SVG; selecting objects to constrain edits; dragging objects into the prompt; prompts reused as toolbar commands; undo/redo.

I did not consult it, and I built from the design text. Choices that likely came from my memory of that system rather than from the design:
- Showing dragged references as **inline tokens/chips inside the prompt** rather than a separate reference list.
- Putting reusable commands as **buttons in a toolbar above the artifact**. The design says "toolbar", but the placement and the "click command, then click objects" flow match what I remember.
- Treating code as **the same document view with a Prose/Code switch** rather than a separate code editor.
- Keeping the **SVG code visible next to the rendered image**. I'm not certain the original does this; it is mainly a way to show the `formal` medium.

The rest are my own defaults, not reproductions of that system's specifics: badge-based routing, the delimiter and marker formats, the id policy, Regenerate, and Alt for points.
