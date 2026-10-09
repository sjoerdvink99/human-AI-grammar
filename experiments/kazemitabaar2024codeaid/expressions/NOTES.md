# NOTES — decisions the design did not determine

The design has expressions only. It has no goal, no system or process descriptions, no representation descriptions,
no references, and no images. Everything below is my choice.

## Interpretation

- **Domain.** `c_documentation_database_1` points to C, and "hidden code", pseudocode, and line explanations point to learning. I read
  the system as a *teaching assistant for students learning C* that avoids handing out solution code. All prompts and the UI copy
  follow from this reading.
- **v1 vs v2.** The identifier suffixes `_v1_*` / `_v2_*` and the actors `model_1` / `model_2` describe two generations of the same
  tool. I built both as one app with a **Version 1 / Version 2** switch. The processes then group into five modes per version,
  which I named from the identifiers: General question, Question from code, Help write code, Explain code, Help fix code.
- **model_1 / model_2.** These are separate role configs in `server/model.ts`, each with its own persona and its own CLI `--model` alias (`MODEL_1`, `MODEL_2`, both `sonnet` by default).
  Every operation has its own task prompt in `server/prompts.ts`.
- **"Hidden" code.** Hidden code is never sent to the browser. For process 1 → 2, the server keeps `general_hidden_code` in an in-memory
  map and gives the client an opaque `codeToken`. The client calls `/api/v2/pseudocode` with it as soon as the answer arrives. That call is
  the trigger for process 2, so the answer appears first and the pseudocode loads after it.
- **Process 4 trigger.** The `FunctionDocs` component runs the docs match automatically whenever function names arrive.
- **Process 13 vs 12.** Free follow-ups loop back to `general_thread_v2_1`, so the version stays the same. A suggested follow-up produces
  `general_thread_v2_2`, so `Thread.version` goes up by one. Once a suggested follow-up has been asked, the suggestion chips are
  hidden, because the collection is gone from the final state. "Human modify" works like this: clicking a suggestion copies it into the
  editable follow-up box, where the student can change it before asking.
- **Process 10 tool steps.**
  - `tool_1 modify` (buggy_code_1 → _2) normalizes CRLF line endings, tabs, and trailing whitespace.
  - `tool_2 match` is an LCS line diff on trimmed lines.
  - `tool_1 assign` gives each buggy line one of `unchanged | modified | removed | missing_after`.
  - `annotated_buggy_code_v2_1` is a numbered listing with `//@label` markers.
  - `model_2 expand` appends `//#> hint` to each marked line.
  - `tool_1 extract` reads the hints by line number, so the student's original code text is always what gets shown.
- **Process 19 `tool_1 select`.** It keeps only the suggestions. It strips code fences and drops any suggestion that contains a line of the
  hidden fixed code.
- **Processes 20/21 categorical requests.** `example_request` ∈ {minimal, realistic} and `documentation_request` ∈ {summary, full}.
  The design only says these values are categorical; the value sets are my own.
- **v1 keywords.** `model_1` marks terms with `[[keyword]]`, and `tool_1 extract` strips the markup and collects the unique keywords. In the answer,
  keywords become clickable highlights and are also listed as chips. Clicking one opens a panel with three tabs:
  Example (process 20), Documentation (21), and Ask about it (22).
- **Usefulness feedback (14).** There is one 👍/👎 control per answer turn, plus an optional comment. It is saved as a record
  `{threadId, turnIndex, rating, comment}` appended to `data/feedback.jsonl`. It appears in v2 only, which matches the design.

## Where I went slightly beyond the literal expressions

- The design gives line-hover selection (processes 3/9) and docs lookup (4/5) only for the general-question flow and explain-v2. I reuse the same
  `LineExplainer` and `FunctionDocs` components to *display* `context_/write_ pseudocode_explanations` and `context_/write_/explain_function_names`
  in processes 6, 7, and 8. Without them those representations would have no rendering. v1 explain (18) also shows its line explanations with
  hover. No new model steps were added.
- When the fix model returns code with no line differences, process 10 skips the `model_2 expand` call and shows only the summary.
- Model JSON output is validated with zod and retried once on failure. Pseudocode lines that end in `;`, `{` or `}` have those characters stripped, so C syntax doesn't leak into the pseudocode.
- Every generative result has a loading state, an error with "Try again", and a "Regenerate" control.

## Data formats

- Structured model outputs are JSON objects. The field names are listed in `server/prompts.ts`, for example `{answer, code, function_names, followup_suggestions}`.
- Annotated pseudocode is one line per step, written as `step  #> explanation`. Annotated code is a numbered listing, written as `N | code  //#> explanation`.
- `Thread = {id, version, system, turns[{question, answer, kind}]}`. Threads live in client state only and are not persisted.
- The C documentation database is a hand-written list of about 80 entries covering stdio, stdlib, string, ctype, math, time, assert, unistd, wait, and pthread (`server/cdocs.ts`). Each entry has a name, header, signature, description, return value, and an optional example.

## Libraries, layout, styling

- **Libraries.** Vite, React 19, TypeScript, Express 5, zod 4, marked, vitest, tsx, and concurrently. There is no UI kit.
- **Rendering and highlighting.** Markdown is rendered with marked, with raw HTML escaped. The C syntax highlighter is a small regex tokenizer I wrote rather than a library.
- **Layout.** A top bar holds the version switch, a tab row holds the modes, and below that is a two-column layout: a sticky input panel on the left and a results panel on the right. Line explanations appear in a sticky yellow card beside the code. Hovering a line previews its explanation and clicking pins it.
- **Fix hints.** Lines are color-coded by change label: amber for modified, red for removed, and a purple dashed underline for missing-after. Each changed line also gets a text badge.
- **Session state.** All ten version×mode views stay mounted, so switching tabs or versions keeps their state.

## Did the design remind me of a published system?

Yes. The structure strongly reminded me of **CodeAid** (Kazemitabaar et al., CHI 2024). CodeAid is an LLM-based programming assistant
deployed in a university C programming course. It has the features *General Question*, *Question from Code*, *Help Write Code*, *Explain Code*,
and *Help Fix Code*. It avoids showing solution code, giving interactive pseudocode with line explanations, documentation for C
functions, and line-level fix hints instead. It was deployed in two versions. I did not look it up. These choices came from my memory of
it rather than from the design:

- the C programming course and student framing, and the "never show full solution code" stance in prompts and UI copy;
- the names of the five modes;
- reading v1/v2 as two deployment iterations and exposing both through a version switch;
- the hover-for-explanation interaction on pseudocode lines, and the clickable C function documentation chips;
- showing fix hints as highlighted lines of the student's own code instead of a corrected version;
- in v1, making keywords in the answer clickable for examples/documentation/questions. I remember this only vaguely, and the value sets
  (minimal/realistic, summary/full) are my own;
- the thumbs-up/down usefulness rating.

These choices are my own and do not come from that paper: the exact prompts, the `#>` / `//#>` annotation formats, the LCS-based labeling with
four labels, the curated documentation database, the token mechanism for hidden code, and all visual styling.
