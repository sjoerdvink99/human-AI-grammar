# PLAN — System X

The design has one process, opaque identifiers (r1…r14), and no goal, descriptions,
representation notes, references, or images. Every content decision below is therefore an
inference, chosen so that the 19 steps form one coherent workflow:

**Interpretation:** an *image-grounded description studio*. A user uploads an image (chart,
figure, screenshot, photo), states a purpose, and gives guidelines. Model 1 (the *author*)
extracts what is in the image, extracts facts, generates insights and composes description
drafts, with the human editing each stage. Model 2 (the *evaluator*) then turns the guidelines
and an evaluation goal into criteria (refinable in a loop), scores the drafts, checks their
grounding, composes revised drafts, and produces a final scorecard the human edits.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 `image` | artifact visual | uploaded image (PNG/JPEG/GIF/WebP), stored server-side, shown sticky in the UI | `server/index.ts`, `src/components/ContextPanel.tsx` |
| r2 `task` | instruction language | purpose + audience of the descriptions | `src/stages/SetupStage.tsx` |
| r3 `guidelines` | instruction record* | `{id, title, text}` writing / quality guidelines | `shared/schemas.ts` |
| r4 `elements` | artifact record* | `{id, name, kind, details}` visual elements in the image | `shared/schemas.ts` |
| r5 `facts` | artifact record* | `{id, statement, element_ids[]}` facts read from the image | `shared/schemas.ts` |
| r6 `insights` | artifact record* | `{id, insight, fact_ids[], importance: high/medium/low}` | `shared/schemas.ts` |
| r7 `drafts` | artifact record* | `{id, title, text, insight_ids[]}` description drafts | `shared/schemas.ts` |
| r8 `evalGoal` | instruction language | what the evaluation should emphasise | `src/stages/CriteriaStage.tsx` |
| r9 `criteria` | instruction record* | `{id, name, description, guideline_ids[]}` scored 1–5; versions kept per loop round | `shared/schemas.ts` |
| r10 `criteriaFeedback` | instruction language | feedback to refine criteria | `src/stages/CriteriaStage.tsx` |
| r11 `scores` | evaluation record* | `{draft_id, criterion_id, score 1–5, rationale}` | `shared/schemas.ts` |
| r12 `groundingChecks` | evaluation record* | `{draft_id, claim, verdict: supported/unsupported/uncertain, note}` | `shared/schemas.ts` |
| r13 `revisions` | artifact record* | `{id, source_draft_id, title, text, changes}` | `shared/schemas.ts` |
| r14 `finalReport` | evaluation record* | `{draft_id, draft_title, criterion_id, score, rationale}` over revisions | `shared/schemas.ts` |

## Transformations (process order)

| # | actor op | function / component |
| --- | --- | --- |
| 1 | model_1 extract r1+r2+r3 → r4 | `POST /api/extract-elements` → `prompts.extractElements` |
| 2 | human modify r4_1 → r4_2 | `RecordEditor` in `ElementsStage` |
| 3 | model_1 extract → r5 | `POST /api/extract-facts` → `prompts.extractFacts` |
| 4 | human modify r5 | `RecordEditor` in `FactsStage` |
| 5 | model_1 generate~ → r6 | `POST /api/generate-insights` |
| 6 | human modify r6 | `InsightsStage` (`src/stages/AuthorStages.tsx`) |
| 7 | model_1 compose~ → r7 (r4, r5 leave state) | `POST /api/compose-drafts` |
| 8 | human modify r7 | `DraftsStage` |
| 9 | human specify r8 (r3 resurfaced read-only) | `CriteriaStage` goal form |
| 10 | model_2 compose~ → r9 | `POST /api/compose-criteria` |
| 11 | human specify r10 | `CriteriaStage` feedback field |
| 12 | model_2 modify~ r9 → r9 (loop) | `POST /api/refine-criteria`; rounds kept in `criteriaHistory`, revertible |
| 13 | model_2 evaluate~ → r11 | `POST /api/evaluate-drafts` |
| 14 | human modify r11 | `ScoresStage` (`src/stages/EvaluatorStages.tsx`) |
| 15 | model_2 evaluate~ → r12 | `POST /api/check-grounding` |
| 16 | human modify r12 | `GroundingStage` |
| 17 | model_2 compose~ → r13 | `POST /api/compose-revisions` |
| 18 | model_2 generate~ → r14 (state reduces to r14) | `POST /api/final-report`, triggered automatically after 17 |
| 19 | human modify r14 | `FinalStage`, export JSON |

## Open choices (defaults taken)

- Stack: Vite + React + TypeScript client, Express (TypeScript via `tsx`) server, zod validation, vitest tests.
- Model provider: `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed, behind `callModel()` in `server/llm.ts`. model_1 and model_2 have distinct system prompts; optional `MODEL_1`/`MODEL_2` env vars select models.
- Image: given to the CLI as a file path with only the `Read` tool allowed.
- Persistence: session in browser `localStorage`; image on disk in `uploads/`.
- Layout: left step rail, sticky image panel, main stage editor.
- No steps added beyond the design. Step 18 directly follows step 17 with no human step, so the app runs it automatically.
