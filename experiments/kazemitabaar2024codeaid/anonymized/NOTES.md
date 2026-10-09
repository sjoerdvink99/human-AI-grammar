# NOTES — decisions the design did not determine

`design.json` has only the 23 expressions. The name is "System X". The goal, description, representation descriptions, process names and descriptions, references, and images are all empty. Identifiers are opaque (`r1`…`r98`). So nearly everything beyond the step structure (actors, operations, media, roles, collections, versions, and connections) was my decision.

## Interpretation of the domain

- **What the system is for.** I read it as a programming-help assistant for students. The evidence:
  - many `formal` artifacts;
  - `translate` from formal to language, followed by `extract` into a language overview plus a collection of records;
  - a human selecting a *numeric* position, then a tool selecting the matching text (line numbers → line explanations);
  - a fix chain of model modify → tool match → tool assign (labels) → model expand (a diff with explanations);
  - keywords matched by a separate tool (`tool_3`) against a record (documentation lookup);
  - suggested follow-up questions (`instruction language*`) feeding a follow-up loop, and a human evaluation of the response record.
- **Programming language:** Python.
- **Two model roles → two modes.** `model_2` (P1–P14) is an "Assistant" that answers directly and may show code. `model_1` (P15–P23) is a "Tutor" that avoids handing out solutions. They are separate system prompts in `lib/llm.mjs`. The tutor reading of `model_1` comes from P19. There, `model_1 modify` produces code plus instructions, and a tool step then keeps *only* the instructions. I read that as "hints without the fix".
- **What each identifier means:** see the table in PLAN.md. The main readings:
  - r3/r4/r5*/r6* = answer / code example / function names used / suggested follow-ups.
  - r7 = response card record.
  - r13 = documentation index.
  - r17–r25 = question about code.
  - r26–r32 = pseudocode help. r28 is formal but "pseudocode", because the design drops it after translation.
  - r33–r40 = explain code.
  - r41–r51 = fix code.
  - r58 = rating record.
  - r59–r64 = tutor answer: prose plus key points.
  - r69–r72 = task decomposition.
  - r83–r95 = actions on highlighted text.
  - r84 = {code example, usage in a program}.
  - r89 = {simpler, deeper, analogy}.
- **P6 and P7 drop the generated code after `translate`**, so the code is never shown as a code block. I kept that. Each extracted record (r25, r32) carries the code line it explains, so the per-line table still shows the code.
- **P2 continues from P1** through r4. The client triggers it automatically as soon as the P1 answer arrives, so the answer appears first and line explanations load afterwards.
- **P4 runs inside the P1 request** (no human step in between). P5's selection runs client-side on the already-matched r14*. `/api/p5` also exists.
- **P10 `tool_1 modify` (r41_1 → r41_2)** = normalising the code (tabs → spaces, trailing whitespace, CRLF) before it is sent and diffed.
- **P10 `tool_1 assign`** = labelling each diff line `added` / `removed` / `unchanged` (r48*). r47 is the merged diff text with `+`/`-` prefixes.
- **P12/P13/P23 loops** append the exchange to the card's `thread`. The card keeps its id and gets `version + 1`. Earlier turns stay visible. In P13, clicking a suggestion copies it into the editable follow-up box (select → modify) instead of sending it immediately.
- **P14** = thumbs up/down plus an optional comment. It is appended to `data/evaluations.jsonl` and offered only on P1 cards, because the design evaluates only r7.
- **P19 enforcement.** The fixed code (r81) never leaves the server. In addition, any hint that contains a changed line of the fixed code verbatim is redacted (`redactCode`). The constraint is enforced in code, not just in the prompt.
- **P20–P22 prompts** use only the selected text, plus the choice or question. Per the grammar, the preceding state contains only the selection, not the whole answer. The model can therefore notice a truncated selection (seen in testing: "your quote got cut off…").
- **P17**: steps get checkboxes so students can tick them off. The checkboxes are UI-only and not part of the design.
- **P19**: hints are revealed one at a time ("Show next hint"). This is UI-only.
- **Regenerate** on each card re-runs the whole process. That is how I handled `~`.

## Data formats

- **Line explanations (r8, r23, r30)**: plain text with an overview, then `Line N: …` / `Lines N-M: …`. The tool parses this format. Ranges are expanded per line.
- **Annotated code (r35, r47_2, r75)**: the same code with trailing `#> explanation` comments. `alignAnnotations` maps them back onto the original lines by content, so a model that adds or drops lines cannot misplace explanations.
- **Tutor answer (r61)**: prose followed by `- ` bullet lines. `extractKeyPoints` splits them into r62 and r63*.
- **Requests (r19, r34, r43, r53, r67, r74, r80, r94)**: JSON objects embedded in the prompt.
- **All model outputs** use `--json-schema` structured output and are re-validated by a small validator. Markdown fences in code are stripped.

## Libraries, stack, persistence

- **Stack:** Node 20 with zero dependencies (`node:http` server) and a vanilla ES-module frontend with no build step. I wrote a small regex-based Python syntax highlighter instead of pulling in a library. Tests use `node --test`.
- **Model provider:** `callModel()` in `lib/llm.mjs` runs `claude -p --output-format json --json-schema <schema> --system-prompt <role prompt> --tools "" --no-session-persistence`, with `CLAUDECODE` unset. `MOCK_MODEL=1` returns canned outputs for offline UI testing.
- **Persistence:** cards are kept in browser localStorage (last 50). Evaluations go to a JSONL file. There is no database or authentication.
- **Documentation index (r13):** about 50 hand-written Python built-in and stdlib entries in `lib/docs.mjs`. Matching is exact on the name or alias, then falls back to the last dotted component.

## Layout and styling

- **Header:** an Assistant/Tutor toggle, with a blue accent for Assistant and purple for Tutor.
- **Body:** a sticky left panel with tool pills and the input form, and a feed of response cards on the right, newest first.
- **Code views:** line numbers, with a ● mark on lines that have explanations. Clicking a line shows its explanation in a callout below the code. Clicking again deselects it.
- **Diff view:** green rows for added lines and red, struck-through rows for removed lines, plus a collapsible "Copy fixed code".
- **Keyword chips:** outlined in the accent colour when documentation exists and greyed out otherwise. Clicking opens the doc entry (signature, summary, example).
- **Tutor text selection:** a popover with three rows: "Show:" (P20), "Explain:" (P21), and a free-text "Ask about this…" (P22). Results stack under the answer as quoted "explorations".

## Model prompts

The prompts are in `lib/processes.mjs`: one prompt per model operation. They set length limits (e.g. answer ≤ ~150 words, example ≤ 15 lines). The P7 pseudocode prompt forbids writing the Python solution. The P15/P16/P17 tutor prompts ask for guidance rather than solutions. The P19 prompt has the model fix the code privately and write 2–4 progressively more specific hints.

## Verification

- `npm test`: 9 unit tests over all tool steps pass.
- A Playwright walkthrough with the mock model reached every process. P1→P2→P3, P4/P5, P13 select+edit+send, P14 saved, P6, P7, P8/P9, P10/P11, P15, P20/P21/P22 via real mouse text selection, P23, P16, P17, P18, and P19 progressive hints all worked. Cards persisted after reload, with no page errors.
- A real-CLI run of every endpoint succeeded, at about 11–21 s per request. Screenshots are in `docs/`.

## Did the design remind me of a published system?

Yes. The structure strongly reminded me of **CodeAid** (Kazemitabaar et al., CHI 2024), an LLM-based programming assistant deployed in a university C programming course. As I remember it, CodeAid offered:

- general questions answered with an explanation, an interactive example, and relevant function documentation;
- questions from code;
- line-by-line code explanations shown on hover;
- "Help Fix Code", showing fixes with per-line annotations;
- "Help Write Code", showing pseudocode with line explanations instead of solution code;
- suggested follow-ups and thumbs-up/down ratings.

I don't recall CodeAid clearly enough to say what P15–P23 (the `model_1` cluster) correspond to. The selection-based "explain more / example / ask" actions and the hint-only bug help felt like generic tutoring-system patterns, possibly a baseline or a related system.

Choices that came from that recollection rather than from the design:

- **Domain:** reading the whole system as programming help for students.
- **Tool menu:** the five assistant tools and their labels ("General question", "Question about code", "Help write code", "Explain code", "Help fix code").
- **r28 as pseudocode:** treating it as pseudocode, with the prompt forbidding solution code.
- **r13/r14 as documentation:** treating them as a function-documentation index matched to the functions in the example.
- **Line explanations by line selection:** line-by-line explanations revealed by selecting a line. I used click instead of hover.
- **Fix as annotated diff:** the fix shown as a diff with explanations on changed lines.
- **Evaluation as thumbs:** r58 as thumbs up/down.

CodeAid targeted C. I chose Python as a neutral default, not from that knowledge. The second "Tutor" mode, its prompts, and the hint redaction are my own interpretation of the `model_1` processes.
