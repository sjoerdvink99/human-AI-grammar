# NOTES — decisions the design did not determine

The design gave only five expressions. Goal, system description, process descriptions,
representation descriptions, references and images were all empty, so everything below was my choice.

## Overall interpretation

- **What the system is for.** I read it as *making AI-assisted writing visible to readers*. A writer
  works with an assistant (process 1). The record of that work becomes an annotated document for a
  chosen reader (process 2), which the reader can explore (processes 3–4) and annotate (process 5).
- **Two modes in one page.** A *Write* tab covers process 1. A *Read* tab covers processes 2–5.
- **Who acts in process 5.** The design says only "human". I let whoever is viewing the annotated
  document add rationales (it could be the writer explaining choices or a reader commenting). Each note
  is tagged with the active reader role.
- **When process 2 runs.** It runs when a role is picked in the Read tab. The result is cached per
  role. "Re-run labelling" calls model_2 again.
- **Process 1 repeats.** The writer can prompt any number of times before publishing, and every
  prompt/output pair is added to the history. Publishing runs tool_1 extract. It replaces the previous
  history and clears all reader views and rationales.

## Representations and data formats

- **draft**: a plain string plus run-length provenance `[[length, 'h' | outputId], …]`, one origin per
  character.
- **prompt / ai_output**: `{id: 'P1', text}` and `{id: 'O1', promptId, text}`, kept in full and never
  overwritten.
- **editor_history** (graph):
  - nodes are `prompt`, `output` and `segment`;
  - edges are `generated` (prompt→output) and `inserted_as` (output→segment);
  - each output node also records `keptText`, `used` and `revised`.
  - "Revised" means the kept characters, with whitespace normalised, differ from the original output.
- **reader_role** has four fixed values: `instructor`, `peer_reviewer`, `editor`, `general_reader`.
  Each role has its own trace filter (see below).
- **relevant_traces** (graph): one trace per AI output that survives in the draft, filtered by role:

  | Role | Prompts shown | Revisions shown | Minimum kept characters |
  | --- | --- | --- | --- |
  | instructor | yes | yes | 0 |
  | peer_reviewer | yes | no | 0 |
  | editor | no | yes | 15 |
  | general_reader | no | no | 15 |

  So the process 3 and 4 marks only appear for roles that are allowed to see prompts or revisions.
- **feedback_labels\***: one label per trace from the fixed set `review_closely | worth_noting | routine`.
  The label means how closely this reader should look at the AI text. Code checks the labels
  (`validateFeedbackLabels`). The call is retried once, then fails with an error the user can see.
- **encoding_labels\***: `{strong|light|subtle}-{solid|dashed}`.
  - Emphasis comes from the feedback label.
  - Dashed means the writer revised the AI text.
- **process_schema** (graph): `{text, segments, marks, traces, annotations, nodes, edges}`.
  - Segments cover the whole text.
  - Marks are `prompt` (at the start of a trace) or `revision` (at the end of a revised trace).
  - Annotations are added as nodes with `annotates` edges.
- **annotated_document** (visual): rendered HTML, not an image or canvas.
  - AI text gets a background highlight (strength = emphasis) and a dashed underline if revised.
  - Prompt and revision marks are small inline chips.
  - Rationales get a wavy underline, a superscript number, and a margin note.
- **prompt_mark / revision_mark**: a click on a chip. **annotation_target**: the character range of a
  text selection in the rendered document, mapped back to draft offsets.
- **annotated_document_2/3/4** are re-renders:
  - _2 opens an inline "Writer's prompt" card;
  - _3 opens an inline card with a word-level diff between the original AI output and the kept text;
  - _4 shows the new margin note.
- **Rationales are shared across roles.** process_schema_2 is stored. Rationales are document-level and
  are re-applied (same `tool2Modify`) to the views of other roles and to views rebuilt later.
- **No version comparison.** Earlier schema versions are not shown side by side, because no step
  compares them.

## Interaction details

- **Inserting AI text.** AI output is inserted only through *Insert at cursor*, *Replace selection*, or
  pasting text that matches an output. Provenance is tracked with a prefix/suffix diff on each edit.
  - Typed characters are human.
  - Deleting AI text removes its provenance.
  - Typing inside an AI span splits it.
- **Highlighting in the editor.** AI text is tinted using a backdrop layer behind a transparent
  textarea. I chose this over a rich-text editor to avoid a dependency.
- **Other controls.** Each output card has a *Regenerate* button, which re-sends the same prompt as a
  new prompt/output pair. The editor autosaves after a 600 ms debounce. A "New document" button resets
  everything.
- **Loading states.** While waiting for the model, the app shows a placeholder card and "Working…" text.
  There is no streaming, because the CLI's JSON output is returned all at once.
- **Inspecting the graph.** A collapsible "Process schema (graph)" panel shows the raw graph.

## Model prompts (server/models.js)

- **model_1 generate**:
  - system prompt: "writing assistant… reply with ONLY the text to insert";
  - user message: `<draft>` + `<request>`. Only draft_1 and prompt_1 go into the context.
- **model_2 assign**:
  - the system prompt defines the three labels and asks for JSON `{"labels":[{traceId,label}]}`;
  - the user message has `<reader_role>` (title + description), `<document>` (draft_2) and `<traces>`
    (kept text, revised flag, and the prompt / original output when the role's filter includes them).

## Libraries, stack, persistence

- **Back end:** Node 20, Express 4. **Front end:** vanilla ES modules, no build step.
  **Tests:** `node:test`.
- **Persistence:** one JSON file `data/store.json` holding a single document workspace. There are no
  accounts and no multi-document support.
- **Model provider:** `callModel()` in `server/llm.js` spawns `claude -p --output-format json`.
  - `CLAUDECODE` is removed from the environment and the working directory is the OS temp dir.
  - The prompt goes in on stdin and the system prompt through `--append-system-prompt`.
- **Styling:**
  - serif document text, sans-serif UI;
  - amber for AI provenance, blue for prompt chips, orange for revision chips, violet for rationales.
  - **Layout:** editor plus a 380 px assistant column in Write; document plus a 320 px margin column
    in Read.

## Verification

- **Unit tests:** pass for tool_1, tool_2 select/assign/compose/modify, and label validation.
- **End-to-end run against the real CLI:**
  - generate → publish → instructor view (model_2 labelled the trace `review_closely`) → annotate →
    general_reader view (no marks, rationale carried over);
  - in headless Chromium: clicking the prompt mark showed the prompt card, clicking the revision mark
    showed the diff card, and selecting text then saving a rationale added a margin note. There were
    no console errors.
- **Not verified:** the Write-tab typing and paste provenance was not tested in the browser beyond
  rendering.

## Did the design remind me of a published system?

Yes. Together, the structure reminded me of **HaLLMark** (Hoque et al., CHI 2024, "The HaLLMark
Effect: Supporting Provenance and Transparent Use of Large Language Models in Writing…"). That
system records a writer's interactions with an LLM and visualises which text came from the AI.
The reader-role-dependent annotated view also resembles research on AI-disclosure
"provenance views" for teachers and readers more generally.

These elements are in the design itself: the history graph, prompt marks, revision marks, the
annotated document and rationales. Choices I made from that general knowledge rather than from
the design:

- treating the system as **AI-writing provenance disclosure**;
- the four **specific reader roles** (instructor, peer reviewer, editor, general reader) and
  what each one is shown;
- tinting AI-origin text in the editor, and measuring "% of characters from AI" in the publish
  summary;
- reading "revision" as **comparing the original AI output with what the writer kept** (word diff);
- the meaning of the feedback labels (how closely to scrutinise).

I did not consult the paper or any other source while building this. The details above come from
my general memory of the idea, not of its implementation, and I don't know how closely this matches
the actual system.
