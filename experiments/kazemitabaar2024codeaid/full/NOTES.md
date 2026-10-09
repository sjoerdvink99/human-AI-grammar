# Implementation notes

The design gave the processes, the actors and short descriptions. It had no representation descriptions, no references and no images. This file lists every decision the design left open and what was chosen.

## Stack and infrastructure
- **Backend:** Node 20 using the built-in `node:http`. No npm dependencies.
- **Frontend:** a single static page in vanilla JS and CSS, with no framework and no build step.
- **Model provider:** the `claude` CLI, called from `callModel()` in `server/model.js`. It is spawned with `CLAUDECODE` removed from the environment, with `--output-format json`, `--json-schema` for structured output, `--system-prompt`, `--tools ""` and `--no-session-persistence`. The result is read from `structured_output`, falling back to parsing JSON out of `result`.
- **model_1 vs model_2:** the design only says "language model" for both. They are separate configurations: model_1 is `haiku` (initial version) and model_2 is `sonnet` (redesign). Both are set with environment variables, and both run at effort `low` to keep latency down.
- **Persistence:** threads and hidden code are kept in server memory and lost on restart. Feedback is appended to `data/feedback.jsonl`. There are no accounts; each browser gets a random session id stored in `localStorage`.
- **Tests:** `node --test` covers the unit parsers and diff. HTTP tests run every route against a deterministic mock model (`MOCK_MODEL=1`).

## Data formats (none specified in the design)
- **Hidden code** (general/context/write hidden code, hidden_fixed_code, V1 fixed code) stays on the server and is never put in an API response. A test checks this.
- **general_thread:** `{id, version, mode, messages:[{role, content}], context:{code?, hidden_code?, answer?, pseudocode?}}`.
- **Annotated pseudocode:** one line per row, `pseudocode ||| explanation`, with two-space indentation for nesting. Explanations are tied to 1-based line numbers.
- **Explained code (V1 and V2):** the model reproduces the code and adds `/*@ explanation @*/` comments. These are matched back to the original lines with the same LCS line alignment the analyzer uses, so small reformatting by the model does not break the mapping.
- **V1 keyword markup:** `[[keyword]]` inside the answer. Extraction turns it into text segments plus a keyword list.
- **Fix annotations:** tool_1 assign writes markers into the buggy code: `/*#n MODIFIED*/` or `/*#n REMOVED*/` at the end of a line, and `/*#n ADDED*/` on its own line where code is missing. model_2 expand rewrites each marker to `/*#n KIND: hint*/`, and tool_1 extract reads the hints back by id.
- **Change labels:**
  - Within a hunk of differing lines, removed and added lines are paired one-to-one as `modified`.
  - Extra buggy lines are labelled `removed`.
  - Extra corrected lines become one `added` insertion point.
  - Differences that are only blank lines are ignored.
  - I chose per-line pairing after a live test, where one marker for a three-line hunk left two lines without hints.
- **Code normalization (tool_1 modify):** CRLF becomes LF, tabs become 4 spaces, trailing whitespace is removed, leading and trailing blank lines are trimmed, and three or more blank lines collapse to one. The student sees the normalized code, so the line numbers they see match the analyzer's.
- **Usefulness feedback:** `{responseId, threadId, kind, rating 1–5, reason?, at}`.
- **C documentation database:** `{name, header, prototype, usage, returns, example}` for 65 common functions from stdio, stdlib, string, ctype, math, time and assert. I wrote it by hand in `scripts/build_c_docs.mjs`. Matching is exact on the name after trimming `()` and qualifiers. Names that aren't in the database are shown greyed out and have no popover.

## Validation of generative outputs (`~`)
- **V2 answers:** fenced code blocks are replaced with "(code withheld)" before display. The prompts also forbid code.
- **Pseudocode:** the share of lines that look like C is measured (`;` endings, type declarations, `printf(`, braces, `#include`). If it is ≥ 25%, the call is retried once with a stricter prompt. Any C-like lines that remain are replaced with "(step hidden)".
- **Fix hints:** each hint is checked for verbatim reproduction of a non-trivial line of the hidden fixed code. If found, the call is retried once with a stricter prompt; hints that still leak are replaced with a generic hint.
- **Inputs:** required fields and length limits are checked on the server. Output arrays are capped (12 functions, 3 follow-up suggestions, 20 subgoals).
- **Loading:** a spinner text is shown during each model call. Results are not streamed, because the CLI is called in JSON mode.
- **Regeneration:** each main response card has a "↻ Regenerate" button that sends the same input again as a new card. In V2 it is blocked by the feedback gate like any other request.

## Triggers and flow decisions
- **Process 2** is a separate request. The client sends it automatically after a General Question (V2) answer when the server reports `hasCode`, so the answer appears first and the pseudocode loads after it.
- **Processes 6 and 7** do generate, translate and extract inside one request, because the design describes them as a single process.
- **Process 4** (documentation lookup) runs on the server right after the model answers. I also applied it to the function names from Question from Code, Help Write Code and Explain Code (V2). The design produces those names but only shows the lookup for General Question.
- **Follow-ups:**
  - In V2 they are available for General, Question from Code, Help Write Code and Explain Code, as process 12's description says. Help Fix Code has none.
  - In V1 only General Question has follow-ups (process 23).
  - The model sees the hidden code and the student code in its context for follow-ups, but is told never to reveal them.
- **Suggested follow-ups (process 13):** clicking a chip fills the follow-up field, where the student can edit it. Submitting uses the separate "suggested follow-up" prompt. If the student clears the field, it goes back to the normal follow-up path.
- **Mandatory feedback (process 14):**
  - Applies to every V2 response, including each follow-up answer. Rating buttons 1–5 appear under each response, with an optional reason field.
  - While any rating is pending, all V2 submit, regenerate and follow-up buttons are disabled and a banner explains why. The server enforces the same rule by returning HTTP 409.
  - Unrated responses from before a page reload are shown at the top so they can be rated.
  - V1 has no gate.
- **Inline Code Exploration (V1, processes 20–22):** clicking a keyword opens a small panel with "Generate example", "Generate documentation" and an "Ask" field. Results pile up under the answer. In line with V1's behaviour, the generated example code is shown here.
- **V1 Help Fix Code:** only the bullet suggestions are returned. The fixed code is dropped on the server, which is the tool_1 select step.

## Layout and styling
- A header holds the product name and a two-way version switch, "Redesigned (V2)" / "Initial (V1)", with V2 as the default.
- A left sidebar lists the five help types, with a one-line note that solutions are never shown.
- The main column has the request form on top and response cards below, newest first.
- Line inspection uses a two-column layout: code or pseudocode with line numbers on the left, and a sticky explanation panel on the right that fills on hover or keyboard focus. Lines that have explanations get a dotted underline.
- In Help Fix Code:
  - lines to modify have a yellow background
  - lines to remove have a red background
  - missing code is a green "+ code missing here" pill between lines
  - a legend explains the colours
- Function documentation appears in a hover popover showing prototype, usage, return value and example.
- The C syntax highlighter is a small built-in tokenizer, so no CDN is needed. Answers use a small Markdown renderer.
- The palette is neutral grey with a blue accent, in a system font.

## Model prompts
All prompts are in `server/prompts.js`, one per model operation, each with its own JSON schema. The main choices:
- **V2 prompts share a "teaching assistant for an introductory C course" system preamble.** They forbid complete solutions in anything the student sees.
- **General V2 output:** `{answer, code, functions, followups}`, with exactly 3 follow-up suggestions. `code` is empty for purely conceptual questions.
- **Fix V2 output:** `{fixed_code, summary}`. The prompt asks for *minimal* changes that keep the student's structure, so the line matching produces useful labels.
- **V1 prompts are shorter and simpler.** They reflect the "initial version":
  - the general answer is limited to about 150 words and marks 2–6 keywords
  - Help Write Code returns subgoals and pseudocode directly, without a hidden implementation

## Things not verified
- I did not test the UI in a real browser; only a JS syntax check was run on it. Each server route was exercised live against the `claude` CLI: V2 general, pseudocode, fix and explain, and V1 general, write and explore example. Every route was also run with the mock model in tests.

## Did the design remind me of a published system?
Yes. It closely matches **CodeAid** (Kazemitabaar et al., "CodeAid: Evaluating a Classroom Deployment of an LLM-based Programming Assistant that Balances Student and Educator Needs", CHI 2024). CodeAid was deployed in a university C programming course and offers General Question, Question from Code, Explain Code, Help Write Code and Help Fix Code. It has interactive pseudocode, hover explanations, a fix view that highlights lines and suggestions, C-function documentation, and a redesign during the semester. I did not look anything up; this is from memory.

Choices that came from that knowledge rather than from the design:
- **model_1 as a smaller, cheaper model (`haiku`) and model_2 as a stronger one (`sonnet`).** I recall the original moving to a more capable model in its redesign. The design only says "language model" for both.
- **Framing the prompts as a teaching assistant for a CS1/CS2 C course** that should help without giving away solutions. The design says "students' C programming questions" and "without directly displaying generated code solutions"; the course framing is mine.
- **Showing missing code as a marker between lines** in the fix view. The design mentions an "indicated insertion point"; I recall that view, but the concrete styling is my own.
- **Sending the student's question to one of five assistance types chosen from a menu** (a sidebar here). The design implies separate processes but not how the student picks between them.

Everything else was chosen from the design text or as a generic default, without trying to reproduce the original's look:
- the colours, layout, data formats and marker syntaxes
- the contents of the documentation database
- the feedback widget design
- the retry and validation rules
