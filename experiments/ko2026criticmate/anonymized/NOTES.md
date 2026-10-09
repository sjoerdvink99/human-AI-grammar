# NOTES — decisions the design did not determine

The design gives only the structure of one process: roles, media, actors, operations, versions
and one loop. It has no goal, no description, no representation contents, no references and no
images. All identifiers are opaque (`r1`…`r14`). Everything below is my choice.

## Meaning of the representations (the largest open decision)

| id | design type | what I chose |
| --- | --- | --- |
| r1 | artifact visual | an uploaded image (PNG/JPEG/GIF/WebP, ≤10 MB): chart, figure, screenshot or photo |
| r2 | instruction language | task: what the descriptions are for and who reads them |
| r3 | instruction record* | guidelines `{id,title,text}`, with 3 editable defaults |
| r4 | artifact record* | visual elements `{id,name,kind,details}` |
| r5 | artifact record* | facts `{id,statement,element_ids}` |
| r6 | artifact record* | insights `{id,insight,fact_ids,importance}` |
| r7 | artifact record* | description drafts `{id,title,text,insight_ids}`, 3 alternative approaches |
| r8 | instruction language | evaluation goal |
| r9 | instruction record* | criteria `{id,name,description,guideline_ids}` on a 1–5 scale |
| r10 | instruction language | free-text feedback on the criteria |
| r11 | evaluation record* | per draft × criterion score with rationale |
| r12 | evaluation record* | second evaluation pass: claim-level **grounding** checks (supported / unsupported / uncertain) |
| r13 | artifact record* | revised drafts `{id,source_draft_id,title,text,changes}` |
| r14 | evaluation record* | final scorecard for the revisions, per revision × criterion |

The overall reading, "an image-grounded description studio with an author model and an evaluator
model", is my inference from the shape of the process: two extract steps, then generate, then
compose with model_1, followed by criteria, a refinement loop, two evaluate steps, a revision and a
report with model_2.

## Interpretation of process details

- **model_1 vs model_2**: same CLI and default model, but different appended system prompts (author vs evaluator). `MODEL_1`/`MODEL_2` can select different models.
- **Prompts are built strictly from the preceding state.** Guidelines (r3) are therefore *not* sent to steps 3–7, because r3 is absent from those states. They come back read-only at step 9, where they reappear in the design.
- **The image is sent to every model call**, since r1 is in every state before the last one. The CLI receives it as a file path and may use only the `Read` tool.
- **r9 is not human-editable.** The design has the human only *specify* feedback (r10), not modify r9, so criteria are shown read-only and changed through the loop.
- **Loop (step 12)**: "Refine criteria" can be repeated. Every round is kept with the feedback that produced it, and any round can be restored. The loop ends when the user clicks "Evaluate drafts".
- **Step 18 has no human step before it**, so it runs automatically right after step 17 behind one button. If only step 18 fails, a "Retry final report" button appears.
- **Final state contains only r14.** The final view therefore shows only the scorecard (revision titles, no image, no context panel). The revised texts (r13) are included in "Export full session". This follows the design literally. A real product would probably show r13 here.
- **"Continue to evaluation"** is a plain navigation button between step 8 and step 9. It is not an extra transformation.
- **Re-running a step** asks for confirmation and clears all downstream results.

## Generative-output handling (`~`) and validation

- Structured output through `claude -p --json-schema`, validated again with zod on the server. Invalid output gets one retry that includes the validation error.
- Code-level constraints: unique ids; references (`element_ids`, `fact_ids`, `insight_ids`, `guideline_ids`, `draft_id`, `source_draft_id`) are filtered to ids that exist; insights must cite at least one fact; scores are integers 1–5; r11 and r14 must cover every draft × criterion pair or the step fails with an error the user can retry.
- UI: a busy state with an elapsed-seconds counter and spinner, inline errors, and a "Regenerate" button. Every output lands in an editable view before the next step uses it.
- Timeout of 5 minutes per call.

## Stack, layout, styling

- Vite + React 19 + TypeScript client; Express + multer server run with `tsx`; zod 4 (`z.toJSONSchema`) for schemas; vitest for tests. No UI library and no state library (`useState` + `localStorage`).
- Persistence: the session lives in browser `localStorage`, images are stored in `uploads/`, and the server is stateless.
- Layout: three columns. On the left, a step rail grouped "Author · model_1" and "Evaluator · model_2". In the middle, the current stage. On the right, a sticky context panel showing the other representations in the current state (image, task, elements and facts, insights, drafts), as `a + b` requires.
- Each heading shows its design id and type (e.g. `r4 · artifact record*`), and each model button shows its operation (e.g. `[model_1 extract]`), so you can trace the UI back to the design.
- Collections are editable tables with add and delete. Drafts are cards with word counts. Scores are a draft × criterion matrix with 1–5 toggle buttons, rationale fields, a coloured cell background and a mean bar. Grounding rows are coloured by verdict.
- Default port 8791. 8787 was in use on this machine by another process.

## Verification done

- `npm run typecheck`, `npm run build` and `npm test` (6 tests) pass.
- All 10 model operations were run end to end against the real `claude` CLI on a generated bar chart, first through the API and then by clicking through the whole UI in headless Chromium. Steps took 7–24 s each. All 19 transformations, including the loop and restoring a round, can be reached in the UI. An unsupported claim inserted by hand into a draft was flagged at step 15 and removed in r13.

## Did the design remind me of a published system?

Not of any one specific system, and the opaque identifiers gave no domain clue. The second half
(an LLM composes evaluation criteria from user input, the user refines them, the LLM grades outputs
per criterion, and the user corrects the grades) resembles **EvalGen** (Shankar et al., "Who
Validates the Validators?", UIST 2024) and, more loosely, **EvalLM** (Kim et al., CHI 2024). The
first half (image → extract → extract → generate → compose) loosely resembles chart-description and
alt-text pipelines from the visualization accessibility literature, but I could not tie it to one
paper.

Choices that came from that background knowledge rather than from the design:
- Making r9 *evaluation criteria* with a 1–5 scale, generated from guidelines plus a stated goal and refined from natural-language feedback (EvalGen/EvalLM style).
- Making r11 a draft × criterion score matrix with rationales that the human can override.
- Making the image domain "descriptions / alt text of charts and figures", and the element → fact → insight → description chain, which follows my general knowledge of layered chart-description models (e.g. Lundgard & Satyanarayan's semantic levels). I did not apply that model formally.
- Making the second evaluation (r12) a claim-level grounding check, a common pattern in hallucination-checking work, not something taken from a specific system.
