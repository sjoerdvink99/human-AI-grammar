# Implementation notes

The design gave only the eight expressions: no goal, no description (overall or per process),
no representation descriptions, no references and no images. Everything below was my decision.

## What the system is

- **Domain.** Identifiers (`story`, `opening`, `writing_prompt`, `style_request`, `elaborations`) led me to
  read this as a fiction-writing assistant built around one shared document. The name "Story Studio" is mine.
- **How processes connect.** All processes that share `story` are modes of one editor, triggered by buttons.
  Process 1's `opening_1` has no declared link to `story_1`; I load the opening into the editor as the story,
  so process 1 starts a story and the other processes work on it.
- **Triggers.** No process had a description, so every process runs when the user asks: a button click.
  Nothing runs automatically. For example, suggested requests are not refreshed while you type.

## Gaps in the grammar I filled

- **Using collections.** Only `alternatives` (process 4) has a select + modify step that produces `story_2`.
  Continuations, elaborations, rewrites, custom_output and followup_output end as plain outputs. I gave them
  all the same process 4 affordance: click a card, edit it in a box, then apply. This adds steps the design
  does not have. PLAN.md gives the proposed expression for continuations, checked with `parse`.
- **Where results go.** Continuations, custom output and follow-up output are inserted at the cursor
  position saved when the request was made. Alternatives, elaborations and rewrites replace the selected span.
  If the span has moved, I find it again by its text. If the story before the cursor has changed, the text is
  appended at the end.
- **Versions.** `story_1 → story_2` became a linear version history: up to 100 versions, Undo/Redo, saved in
  localStorage. Typing creates a version after 1.2 s of idle time. Each applied result and each new opening
  also creates a version.
- **Human modify.** This means editing the chosen candidate in a textarea before applying it. The story
  textarea can also be edited directly at any time.

## Data formats

- Spans are `{start, end}` character offsets into the textarea value. The cursor is a single offset (`selectionEnd`).
- API: JSON POST endpoints `/api/opening|continue|replace|elaborate|rewrite|custom|suggest|followup`.
  Each response includes the composed prompt under its design name (for example `replacement_prompt`)
  as well as the output, also under its design name.
- Model output is structured JSON, using `--json-schema` with fixed-size string arrays or a single string.
  Validation trims whitespace, removes one pair of wrapping quotes, drops empty items and duplicates,
  and drops any candidate identical to the selected original. If nothing usable is left, the call fails
  and the user sees an error and can press Regenerate.

## Model prompts (lib/compose.mjs)

- One shared system prompt: act as a fiction collaborator, match the story's voice, tense and POV,
  add no commentary, return only JSON.
- The story context is capped at 8000 characters before the cursor or span and 2000 after it.
- The cursor is marked inline as `<cursor/>`. Spans are wrapped in `<replace>`, `<elaborate>` or `<rewrite>` tags.
- Counts and lengths:
  - opening: 1–2 paragraphs, about 120–200 words
  - continuations: 3, each 1–3 sentences
  - alternatives: 3, about the same length as the span
  - elaborations: 3, two to three times the length of the span
  - rewrites: 3
  - suggested requests: 4, each under 15 words
- Custom requests and follow-up requests use the same prompt template. Both are "story + request → fulfil".

## Provider

- `callModel({system, prompt, schema})` in `lib/model.mjs` is the only model boundary.
- It spawns `claude -p … --output-format json --json-schema … --system-prompt … --tools ""` with
  `CLAUDECODE` removed from the environment and cwd set to the temp directory, and reads `structured_output`.
- It uses the CLI's default model, or `CLAUDE_MODEL` if that is set. The timeout is 180 s.
- A `mock` provider is used for tests and offline runs.
- Responses are not streamed. The CLI returns a whole result, so the UI shows a spinner instead.

## Stack, layout, styling

- Node 20 built-in `http`, vanilla HTML/CSS/JS, no dependencies, no build step. Tests use `node --test`.
- Two columns: a paper-like serif editor on the left, and a 380 px tool panel on the right. The panel has four
  groups: "Start from a prompt" (collapsible), "At the cursor", "With selected text", and "Ask anything" with suggestion chips.
- Results appear below the panel's controls, with a header, the target passage, candidate cards,
  Regenerate, and a collapsible view of the prompt.
- The palette is warm neutrals with one violet accent. Buttons that need a selection stay disabled until one exists.
- Only one request is shown at a time. A new request replaces the results panel, and stale responses are ignored.

## Did the design remind me of a published system?

Yes. It strongly resembles **Wordcraft** (Yuan, Coenen, Reif & Ippolito, "Wordcraft: Story Writing With
Large Language Models", IUI 2022, Google). That system is a story editor with a seed/start-story control,
continuation at the cursor, infilling/replace of a selection, elaborate, rewrite "to be more X", free-form
requests, and LLM-generated suggested requests (meta-prompting). The eight processes map almost one-to-one onto those controls.

Choices that came from that memory rather than from the design:

- **Interpreting the domain as fiction writing** and the specific button names: "Continue writing", "Replace",
  "Elaborate", "Rewrite as…", "Ask anything", "Suggest requests".
- **Loading the opening into the editor as the story.**
- **Placing the controls in a side panel next to a document editor**, with results shown as a list of
  choosable candidates.
- **The rewrite input as a short "as …" style phrase**, for example "more suspenseful".
- **Generating several candidates for continuation, replace, elaborate and rewrite, but a single output for
  free-form and follow-up requests.** This also matches the `*` markers in the design.

The prompt wording, the validation rules, versioning and Undo, the edit-before-apply box, and the visual styling are
my own choices. I did not consult Wordcraft's prompts or code.
