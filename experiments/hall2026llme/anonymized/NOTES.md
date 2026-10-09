# NOTES — decisions the design did not determine

The design specifies only the structure: four processes over seventeen anonymised
representations (`r1`…`r17`), with roles, media, actors and operations. It has **no goal,
no system or process descriptions, no representation descriptions, no references and no
images**. So everything about *what* the representations contain is my choice.

## 1. Domain and meaning of each representation

I chose **analogy-based explanation of a concept for a specific reader** ("Analogy Studio").
I picked it because it fits the structure: two input texts, a single overview, a batch of
candidates that each come with an evaluation, a per-item rate-and-refine loop, a growing
collection of accepted items, and a final composed text with a visual.

| id | design type | my interpretation |
| --- | --- | --- |
| r1 | artifact language | concept / passage to explain |
| r2 | artifact language | audience description (the design calls this an *artifact*, not an instruction; I treat it as an editable input text) |
| r3 | artifact language | plain-language overview of r1 for r2, written without analogies |
| r4 | evaluation language | the user's free-text critique of r3 |
| r5 | instruction language | the user's free-text instruction/notes about r3 |
| r6* | artifact language collection | analogy candidates (rendered text of a structured analogy) |
| r7* | evaluation language collection | one model critique per candidate, paired 1:1 with r6 |
| r8 / r9 | artifact / evaluation language | the candidate under review and its critique |
| r10 | artifact record | structured analogy `{title, sourceDomain, explanation, mappings[{source,target}], limitations}` |
| r11 | evaluation numeric | 1–5 star rating |
| r12 | instruction language | free-text revision instruction (required before refining) |
| r10_2 | artifact record | r10 annotated with this round's rating, instruction and earlier rounds |
| r13 | instruction language | revision instruction text composed deterministically from r11, r12 and the history |
| r14 | artifact language | text of the record version the user chooses to keep |
| r15* | artifact language collection | kept analogies |
| r16 | artifact language | explainer article `{headline, body}` |
| r17 | artifact visual | poster: deterministic SVG made from r16 with r3 as an "In short" box |

## 2. Interpreting the process structure

- **Triggers**: none are given. Processes 1 and 2 each have a button that is enabled once r1/r2 pass validation. Process 3 starts with "Review next candidate". Process 4 starts with "Compose explainer", which is enabled once r3 exists and r15 has at least one item.
- **r4 and r5 are terminal**: no later step consumes them (process 4 uses only r3 + r15). I capture, show and persist them (and include them in the session export), but no prompt uses them. I did not add a regenerate-from-feedback loop because the design has none.
- **P3 `[tool select]`**: the step is deterministic, so I implemented it as a **review queue** that takes the next queued candidate in generation order. Running P3 once per candidate explains why r15 is a collection built from single r14 items. The tool also lifts the structured record (r10) out of the candidate; to make that deterministic, the P2 model returns structured JSON, and r6 is the rendered text of that JSON.
- **The loop `[model modify]~ -> r10_1`**: every round is stored as a version with the rating and instruction that produced the next one. The button changes from "Refine" to "Refine again".
- **`[human select] -> r14`**: the user picks one version from the round history using radio buttons (the latest is selected by default), then clicks "Keep vN".
- **Addition not in the design**: a **"Skip candidate"** button. Without it, every reviewed candidate would end up kept. It only changes queue status; it adds no representation.
- Generating new candidates replaces the unreviewed and skipped ones and keeps the record of kept ones. Regenerating the overview clears r4/r5.
- `r10_2` and `r13` are composed on the client (`src/tools.ts`) and sent to the server. The server adds them to the model-modify prompt together with r1, r2, r8 and r9, which is the preceding state.

## 3. Model prompts and output formats

- One prompt per model operation (`server/model.ts`): overview 120–220 words with no analogies; 5 candidates, each from a different source domain the audience is likely familiar with, with a 2–3-sentence critique of accuracy, familiarity and how it could mislead; revise-record; and an explainer of 250–450 words that uses every kept analogy and notes where each one breaks down.
- Inputs are wrapped in XML-like tags. Outputs are a single JSON object, validated with zod (length limits, 1–8 mappings, 1–8 candidates). If validation fails, the call is retried once with the error message, and after that the user sees an error.
- Provider: `claude -p --output-format json --tools ""`, with `CLAUDECODE` unset, run in an empty temp directory so it cannot read the project, with a 180 s timeout. It uses the CLI's default model unless `CLAUDE_MODEL` is set.
- Model calls do not stream. Each one shows a spinner on its button, and all buttons are disabled while a call runs.

## 4. Stack, persistence and libraries

- Vite + React 19 + TypeScript frontend; Express 5 backend run with `tsx`; zod for validation; vitest for tests; concurrently for `npm run dev`.
- No database. State is held in the browser's `localStorage`, with a JSON session export and a Reset button. The backend is stateless.
- Deterministic tools run in the browser (`src/tools.ts`), so they are easy to test and can be read next to the UI.

## 5. Layout, styling and interaction

- Two columns. On the left (sticky): inputs r1/r2, the two generate buttons, and the overview card with the r4/r5 fields. On the right: candidates list (critique shown under each candidate in an orange "critique" block), review card (r8 and r9 side by side, r10 version list with the mappings shown as a table, star rating, instruction box, collapsible r13 view), kept list, and the explainer and poster card.
- Each element carries a small monospace tag with its design identifier so the code can be traced back to the design.
- Navy/amber palette, system UI font for the app, Georgia serif for the poster. The poster is 900 px wide with a greedy character-count word wrap, and can be downloaded as SVG or as PNG (2× canvas rasterisation).
- Validation messages appear under the inputs. Errors appear in a dismissible red banner.

## 6. Verification

- `npm run typecheck`, `npm test` (7 tests covering the tool steps and JSON validation/retry) and `npm run build` all pass.
- I walked through all four processes end to end against the running API with real `claude` calls (concept: public-key cryptography; audience: retired gardeners). Overview took about 6 s, 5 candidates about 28 s, refine about 12 s, explainer about 8 s, and the poster was rendered (`docs/example-poster.png`).
- I could not drive the React UI in a browser because no headless browser was available. Vite serves the page and the production bundle builds, but I did not visually check the interaction flow in the UI.

## 7. Did the design remind me of a published system?

Not of one system with confidence. The identifiers are anonymised and no descriptions are given, so my reading comes from the structure alone. The structure (generate many candidates, each with a model critique → rate and refine with a human → collect the accepted ones → compose a final artefact plus a visual) resembled several human-AI **analogy and explanation generation tools** from the HCI literature that I know of in general terms. Examples are LLM tools that help science communicators or teachers generate and critique analogies for a target audience, and creativity-support tools that generate, critique and refine ideas. I cannot name one specific paper and be sure it is the source.

Choices that came from that general knowledge rather than from the design:
- The whole **analogy/explanation domain**, and reading r2 as an **audience** description.
- The **analogy record fields**: source domain, mappings between source and target, and limitations ("where it breaks down"). These come from structure-mapping ideas about analogy, not from the design.
- **Critique criteria** in the P2 prompt (accuracy, familiarity to the audience, how it could mislead).
- Reading **r17 as a poster/infographic** of the final explainer. The design says only "artifact visual" produced by a tool.

Everything else (queue semantics for `tool select`, version history, Skip button, stack, layout, prompts' wording) is my own engineering default.
