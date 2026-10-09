# PLAN — implementing "System X" from design.json

The design has 23 processes and two model roles (`model_1`, `model_2`). It has no goal or description. Its representations and processes have no descriptions, and it has no references or images. So the meaning of each identifier below is **my interpretation**, inferred from the media, roles, operations, and how the processes connect. The skill asks for confirmation here. Per the experiment instructions, I took my recommended defaults and continued.

## Interpretation

The structure suggests a **programming-help assistant for students**:

- Many steps produce `formal` artifacts (code).
- `translate` turns code into language, and `extract` then splits that into a summary plus per-line records. A human then selects a line *number* (`selection numeric`) to see the explanation for that line.
- A code-fixing chain runs model modify, then tool match (diff), then tool assign (labels per line).
- Keywords are matched against a documentation record.
- Suggested follow-up questions feed a follow-up loop, and responses can be rated.

The two model roles split the processes into two clusters. I implement them as two **modes** of one app:

- **Assistant mode** (`model_2`, P1–P14). It answers directly and may show code.
- **Tutor mode** (`model_1`, P15–P23). It explains and gives hints, never full solutions. It adds select-text-and-ask interactions.

## Representations

| id | type | contents (interpretation) | file |
|---|---|---|---|
| r1 | instruction language | general programming question | public/app.js (state.assistant.question) |
| r2 | instruction language | composed prompt for P1 | lib/compose.mjs `composeGeneralPrompt` |
| r3 | artifact language | prose answer | server response `answer` |
| r4 | artifact formal | short code example | `example` |
| r5* | artifact language | names of functions/keywords used | `keywords` |
| r6* | instruction language | suggested follow-up questions | `suggestions` |
| r7 | artifact record | response card `{id, kind, question, answer, thread[], …}` | public/app.js cards; lib/compose.mjs `composeCard` |
| r8 | artifact language | line-by-line explanation text (`Line N: …`) | lib/processes.mjs |
| r9 | artifact language | overview of the code | lib/extract.mjs `extractLineExplanations` |
| r10* | artifact record | `{line, text}` per-line explanations | same |
| r11 / r39 / r50 | selection numeric | line number clicked/hovered in code view | public/app.js `codeView` |
| r12 / r40 / r51 | artifact language | explanation of the selected line | lib/select.mjs `selectLine` (mirrored client side) |
| r13 | artifact record | documentation index (Python built-ins/stdlib) | lib/docs.mjs |
| r14* | artifact record | matched doc entries | lib/match.mjs `matchDocs` |
| r15 | selection language | the keyword chip the user clicked | public/app.js |
| r16 | artifact record | that doc entry | lib/select.mjs `selectDoc` |
| r17 | artifact formal | student code (question-about-code) | |
| r18 | instruction language | question about that code | |
| r19 | instruction record | `{code, question}` request | lib/compose.mjs |
| r20 | artifact language | answer | |
| r21 | artifact formal | illustrative code | |
| r22* | instruction-like language | follow-up suggestions (artifact language in design) | |
| r23 / r24 / r25* | language / language / records | line explanation text → overview + per-line records | |
| r26 | instruction language | description of what the student wants to write | |
| r27 | instruction language | composed prompt | |
| r28 | artifact formal | pseudocode | |
| r29* | artifact language | hints/notes | |
| r30 / r31 / r32* | | pseudocode explanations → overview + per-line records | |
| r33 | artifact formal | code to explain | |
| r34 | instruction record | explain request | |
| r35 | artifact formal | code annotated with `# [n]` comments (internal) | |
| r36 | artifact language | summary | |
| r37* | artifact language | key concepts | |
| r38* | artifact record | per-line explanations parsed from r35 | lib/extract.mjs `extractAnnotations` |
| r41_1 → r41_2 | artifact formal | buggy code → normalised (tool modify) | lib/tools `normalizeCode` |
| r42 | instruction language | what goes wrong / expected behaviour | |
| r43 | instruction record | fix request | |
| r44 | artifact formal | fixed code | |
| r45 | artifact language | explanation of the bug | |
| r46* | artifact record | diff hunks/ops | lib/diff.mjs `diffLines` |
| r47_1 → r47_2 | artifact formal | merged diff code → annotated with `# [n]` comments for changed lines | lib/diff.mjs `assignLabels`, model expand |
| r48* | label categorical | per-line label: added / removed / same | |
| r49* | artifact record | per-line change explanations | |
| r52 | instruction language | free follow-up question | |
| r53 / r56 | instruction record | follow-up request `{card, question}` | |
| r54 / r57 | artifact language | follow-up answer, composed into r7's thread | |
| r55_1 → r55_2 | instruction language | selected suggestion → edited by user | |
| r58 | evaluation record | `{cardId, rating: up/down, comment, timestamp}` | data/evaluations.jsonl |
| r59 | instruction language | tutor question | |
| r60 | instruction language | composed tutor prompt | |
| r61 | artifact language | markdown-ish answer: prose + `- ` key points | |
| r62 | artifact language | prose part | lib/extract.mjs `extractKeyPoints` |
| r63* | artifact language | key points | |
| r64 | artifact record | tutor card `{id, question, answer, points, thread}` | |
| r65 / r66 / r67 / r68 | code + question → request → answer | tutor "question about code" | |
| r69 / r70 / r71* / r72 | task → prompt → steps + overview | tutor "break down a task" | |
| r73 … r77* | code → annotated code → summary + per-line records | tutor "explain code" | |
| r78 … r82* | code + issue → (fixed code, hints) → hints only | tutor "hint, don't fix" | lib/select.mjs `selectHintsOnly` |
| r83 / r88 / r92 | selection language | text highlighted in a tutor answer | |
| r84 | instruction categorical | {example-in-code, usage-in-code} | |
| r89 | instruction categorical | {simpler, deeper, analogy} | |
| r93 | instruction language | free question about the selection | |
| r86+r87 / r91 / r95 | generated outputs | shown inline under the card | |
| r96–r98 | tutor follow-up loop | composed into r64 thread | |

## Transformations (process order)

| P | step | implementation |
|---|---|---|
| 1 | tool compose → model_2 generate~ → tool compose | `POST /api/p1` → `processes.p1` |
| 2 | model_2 translate~ → tool extract | `POST /api/explain-lines` (`processes.translateCode`), run automatically after P1 / P6 / P7 |
| 3 | human select line → tool select | `codeView` click → `selectLine` |
| 4 | tool_3 match | `matchDocs` server side, part of `/api/p1` response |
| 5 | human select keyword → tool select | keyword chip → `/api/doc` (`selectDoc`) |
| 6 | human specify → compose → generate~ → translate~ → extract | `/api/p6` |
| 7 | compose → generate~ → translate~ → extract | `/api/p7` |
| 8 | compose → expand~ → extract | `/api/p8` |
| 9 | human select line → tool select | `codeView` |
| 10 | specify → tool modify → compose → model modify~ → tool_2 match → tool assign → model expand~ → extract | `/api/p10` |
| 11 | select line → select | `codeView` on diff |
| 12 | specify → compose → generate~ → compose (loop) | follow-up box on card → `/api/followup` |
| 13 | select suggestion → modify → compose → generate~ → compose | suggestion chip fills editable box → `/api/followup` (r7 → r7_2) |
| 14 | human evaluate | 👍/👎 + comment → `/api/evaluate` |
| 15 | compose → model_1 generate~ → extract → compose | `/api/p15` |
| 16 | specify → compose → generate~ | `/api/p16` |
| 17 | compose → decompose~ | `/api/p17` |
| 18 | compose → expand~ → extract | `/api/p18` |
| 19 | specify → compose → modify~ → tool select (hints only) | `/api/p19` |
| 20/21/22 | select text → specify (categorical / categorical / free) → compose → generate~ | selection popover → `/api/p20`, `/api/p21`, `/api/p22` |
| 23 | specify → compose → generate~ → compose (loop) | `/api/followup` with role model_1 |

## Choices left open (defaults taken)

- **Stack:** Node 20 with no dependencies (`node:http`). The frontend is plain HTML/CSS/ES modules with no build step. Tests use `node --test`.
- **Model provider:** `claude -p --output-format json --json-schema …` behind `lib/llm.mjs#callModel`. `model_1` and `model_2` get separate system prompts.
- **Programming language:** Python.
- **Persistence:** cards live in client memory and are mirrored to localStorage. Evaluations are appended to `data/evaluations.jsonl`.
- **Layout:** a mode toggle (Assistant / Tutor) and a tool picker on the left, with response cards on the right.
