# NOTES — decisions the design did not determine

`design.json` contains only eight expressions with anonymous identifiers (`r1`…`r26`). It has no goal, no description, no process names or descriptions, no representation descriptions, no references and no images. So everything beyond the step structure was my choice.

## Domain and meaning of representations
- **What the system is:** an AI-assisted writing editor. I inferred this from one shared `artifact language` (r4) that is edited through span selections and model operations named generate / modify / expand.
- **r4:** a single plain-text document. r4_1 → r4_2 is a version change, so versions are kept as a history stack with Undo.
- **r1/r3 (P1):** r1 is a free-text brief and r3 is a first draft. The design has no connection from r3 to r4. I added a "Use as document" button that loads r3 into the editor as a new version, so the draft can be used.
- **Selections (r5, r8, r12, r15, `selection spatial`):** a `{start, end}` character range in the textarea. For P2 an empty range (a cursor) is allowed. P3, P5 and P6 need a non-empty range.
- **P2 "generate" from a selection:** continue writing after the selection or cursor (3 continuations).
- **P3 "modify":** rewrite the selected span while keeping its meaning (3 alternatives).
- **P4:** clicking "Choose" on a rewrite (r11) opens it in an editable box. "Replace selection in document" then produces r4_2. If the document changed in the meantime, the app looks for the original text again. If it is missing or appears more than once, the app refuses and asks the user to regenerate.
- **P5 "expand":** elaborate the selected span with more detail (3 versions).
- **P6:** a free-text instruction (r16) plus the selection, giving 3 rewrites that follow the instruction.
- **P7:** a free-text request about the whole document. It returns one response (r21), which can be new text or an answer.
- **P8:** the model suggests 4 short imperative "what to write next" instructions (r23*). Clicking one (r24) generates the text it asks for (r26).
- **Collections where the design has no follow-up step (r7, r14, r18) and single outputs (r21, r26):** these are shown read-only with a Copy button. I did *not* let them write directly into r4, because the design gives a select→modify→r4 step only for r10 (P4). This keeps the build true to the design, but it is a usability gap: a real product would probably offer "Insert" for continuations, expansions and instructed rewrites too.

## Candidate counts and model prompts
- 3 candidates for every `artifact language*` collection and 4 suggestions for r23*.
- The prompts are in `server/compose.js`, one per `[tool compose]` step. The document is wrapped in `<document>` and the span in `<selection>…</selection>` tags. About 4000 characters of context are kept on each side of the selection. The instruction is put in `<instruction>` or `<request>` tags.
- Collections must come back as "Return ONLY a JSON array of exactly N strings". Each reply is validated (`parseStringList`): code fences are stripped, non-strings and empty strings are dropped, and the list is truncated to N. On a parse failure the call is retried once, and then an error is shown.
- Single outputs are trimmed and must not be empty.
- No system prompt and no model flag are passed by default. `CLAUDE_MODEL` can set one.

## Generative handling (`~`)
- Every model step shows a loading state and disables its buttons while running. Errors appear with "Try again", and every result has "Regenerate". Nothing goes into r4 without an explicit human click.
- No streaming, because the CLI's json output arrives all at once.

## Stack, layout, styling
- Node 20 with the built-in `http` module and zero dependencies. The frontend is vanilla JS/HTML/CSS with no build step. Tests use `node --test` with a `MOCK_MODEL` stand-in.
- Layout: a large serif text editor on the left and a 420px tabbed assistant panel on the right with Start / Selection / Ask / Suggest tabs. The header shows the current version (`r4_n`) and an Undo button.
- The editor is a plain `<textarea>`, which is the simplest way to get exact character offsets. Selections are highlighted in yellow and mirrored in a quote box in the Selection tab, because a textarea's selection disappears when it loses focus.
- Persistence: the document and the last 50 versions are kept in `localStorage`. There is no server-side storage.
- The provider is swappable through `callModel()` in `server/llm.js`. It runs `claude -p --output-format json` through stdin with `CLAUDECODE` removed from the environment.

## Did the design remind me of a published system?
Yes. The set of operations strongly resembles **Wordcraft** (Yuan et al., IUI 2022, Google), an LLM-powered story-writing editor. Its controls include starting a story from a prompt, continuing, rewriting a selection, elaborating a selection, rewriting with a custom instruction, and freeform requests. In Wordcraft you choose from several model suggestions in a side panel. The P8 "suggest instructions, pick one, generate" pattern also echoes later Wordcraft-style and Sparks-style "what should I write next" helpers. To a lesser extent the design resembles CoAuthor (Lee et al., CHI 2022).

Choices that came from that recollection rather than from the design:
- Reading the system as a **creative / story writing** editor. The placeholder examples (a lighthouse story) and the "write the next scene / describe a character" wording in the P8 prompt come from this.
- Mapping P2 to "continue", P3 to "rewrite", P5 to "elaborate/expand" and P6 to "rewrite with a custom instruction". These match Wordcraft's control set. The grammar only says generate / modify / expand / modify+instruction.
- Putting candidates in a side panel with choose-then-apply, and having the editor plus a controls sidebar.
- Making P7 a "freeform" request about the whole document.

I did not consult the paper or any code. Everything else (prompts, counts, validation, versioning, styling) is my own default.
