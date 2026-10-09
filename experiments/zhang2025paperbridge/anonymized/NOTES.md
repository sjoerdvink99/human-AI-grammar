# NOTES — decisions the design did not determine

The design gave only the nine expressions. It had no goal, no system or process descriptions, no representation
descriptions, no references and no images. Everything below was my choice. PLAN.md has the full mapping.

## Domain and meaning of the representations
- **Domain.** I read the system as a *creative concept studio*. You search for inspiration sources, curate them, develop a campaign, product, story, event or service concept, and produce visuals and a final board.
- **r1** is the search query and **r2** is the project brief. The design only says both are `instruction language`. I gave the query to the retrieval tool and carried the brief forward into later model prompts.
- **r3** is a source record `{id, title, snippet, url, origin}`.
- **r4** is a single label record for the whole collection, keyed by source id. Each entry is `{theme, keywords[], relevance: high|medium|low}`. r4_1 is the model's version and r4_2 is the human-edited one. Edited rows show an "edited" badge.
- **r5** is a selection record: `{sourceId, title, snippet, label}`. The labels go along, so the human's edits reach later prompts.
- **r6** is the concept type: `campaign | product | story | event | service`. Explore and Direct share one state, as the `design` output says.
- **r7** is an idea `{id, title, summary, rationale, sourceIds}`. Each round generates 8.
- **r8** is the "numeric" output of model_2 translate. The local CLI has no embedding endpoint. So model_2 rates each idea from 0 to 1 on 8 fixed attributes (novelty, feasibility, emotional, playful, practical, technological, social, visual), and that vector serves as the embedding.
- **r9** holds the scores: diversity (mean Euclidean distance to the other ideas, normalised), novelty (the attribute), and score = 0.6·diversity + 0.4·novelty.
- **r10** is a shortlist of 4 ideas, picked greedily: start from the best score, then keep adding the idea that is farthest from those already chosen, weighted by its score.
- **r11** is the chosen idea. **r14** is a richer concept record `{title, tagline, description, audience, tone, keyElements[]}`. I made them different types because only r14 feeds copywriting (process 8).
- **r12** is the refinement request `{target: field|whole, direction, keep[]}`. Fields listed in "keep" are restored in code after the model call, not just requested in the prompt.
- **r13** holds the attributes the human assigns: `{audience, tone, keyMessage, mustInclude}`. When the human fills in audience or tone, those values overwrite the model's output.
- **r15** is the illustration style: `flat | line-art | geometric | retro | playful`.
- **r16** is the illustration. The CLI cannot produce raster images, so model_3 hand-writes an **SVG**. `server/svg.ts` checks the output and strips scripts, event handlers, foreignObject, `<image>` and external hrefs.
- **r17** holds the composed visuals. r17_1 and r17_2 are 600×500 cards: the illustration plus a dark title band showing the title and summary or tagline. r17_3 is the copy laid out with one of four templates.
- **r18** is the copy format: `headline | slogan | social-post | pitch | poster-text`. Each format has a character limit (`COPY_LIMITS`) that is enforced by the output schema.
- **r19** is the copy text. It is shown read-only with a "Regenerate copy" button, because the design has no human modify step for it.
- **r20** is the layout: `bold | minimal | quote | banner`.
- **r21** is an ordered selection of the available r17 visuals; the order is set by click order. **r22** is the board: a grid of the chosen visuals under a title, downloadable as SVG or PNG.

## Process triggers and interaction details
- After the search returns, model_1 assign runs automatically, because nothing in the design comes between the two steps.
- Process 2 runs as one button. Generate, translate, evaluate and select run in sequence, and a status line names the current actor and step. The intermediate outputs (all ideas, attribute bars, scores) stay inspectable.
- The human select (r10 → r11) happens only on shortlist cards. The other ideas appear in a collapsed "Other generated ideas" list without a choose button, which matches the design, where the human picks from r10.
- Refine loops (processes 3 and 5) work like this:
  - The human edits fields directly. Edits are saved as a version, or saved automatically when the human starts a refine.
  - The model's revision appears as a proposal with changed fields highlighted, and the human chooses Accept, Discard or Regenerate. This review is how I handled `~` before a result is committed.
  - The version history shows the origin of each version (model, human, model-refine) and offers Restore.
  - After the first round the button reads "Refine again".
- Processes 6 and 7 are a style selector plus a "Generate illustration" button. Composition (tool_3) runs automatically after generation, and both the raw illustration (r16) and the card (r17) are shown.
- In process 8, picking a format generates copy. Picking a layout composes the card, and it recomposes automatically if the copy is regenerated.
- Processes 2–3 (Explore) and 4–5 (Direct) are separate sidebar steps that start from the same r5 and r2. The Visualize step has three side-by-side panels, one each for processes 6, 7 and 8.
- Every generative step has a loading state, an error message and a regenerate control. Every model output is validated with zod and retried once if it fails.

## Model prompts
- There is one prompt per operation, in `server/model.ts`. Each is built only from the representations in the preceding state.
- The three model roles have different system prompts:
  - model_1 is a "creative strategist".
  - model_2 is an "analyst who rates on fixed attributes".
  - model_3 is an "illustrator who draws with hand-written SVG".
- Each role can use a different model through `MODEL_1`, `MODEL_2` and `MODEL_3`.
- Structured output uses the CLI's `--json-schema`, with the schema generated from zod by `z.toJSONSchema`. As a fallback, `extractJson` takes the first JSON block from the text.
- The CLI runs with `--tools ""` and a custom `--system-prompt`, in a temporary working directory so no project context leaks into it.

## Layout and styling
- A left sidebar with five steps (Sources, Explore ideas, Direct a concept, Visualize, Board) and a main column holding panels. The steps are a mix of process groupings; the Explore and Direct steps also contain their refine loops.
- A light neutral theme with an indigo accent and Inter or system fonts. Small grey tags (e.g. `R11 ARTIFACT`) mark each control with its design identifier for traceability.
- Sources are shown in a table with inline-editable label cells. Ideas are cards with bar charts for scores and attributes.
- Composed visuals are SVG and are shown in `<img>` tags as data URLs.

## Data, persistence and libraries
- Retrieval uses the Wikipedia search API (`generator=search`, intro extracts), with no key, a 10 s timeout, and a 15-entry offline corpus as fallback.
- There is no database. The whole client state autosaves to `localStorage`, and "Start over" clears it.
- Stack: Node 20, Express 5, zod 4, React 19, Vite 6, TypeScript, tsx, and vitest. The model client is the Claude Code CLI only, with no SDK.
- Tests (`tests/tools.test.ts`, 10 tests) cover evaluate and select, offline search, SVG sanitising and ID prefixing, composition (including well-formed attributes), and JSON extraction.

## Verification performed
- `npm run build` (tsc and vite) passes and `npm test` passes, 10 of 10.
- I called every endpoint with the real CLI, and the composed board renders correctly in rsvg-convert.
- I drove the UI with headless Chromium (Playwright) through processes 1, 2, 3, 4, 6, 7, 8 and 9: search and label, a label edit, selection, idea generation and shortlist, choosing an idea, editing, refining with "keep title" (enforced) and accepting, generating a concept, both illustrations, copy plus layout, and composing the board.
- Process 5 (concept refine) uses the same component and the same kind of endpoint. I checked it at API level (`keep: [tagline, audience]` was preserved), not by clicking through the UI.
- Bug found and fixed while walking through: copy cards with the `quote` layout emitted a duplicate `font-family` attribute, which made invalid SVG. A regression test covers it now.

## Did the design remind me of a specific published system?
Not clearly. The structure reminded me of a family of HCI creativity-support systems:
- **CreativeConnect** (Choi et al., CHI 2024): the model extracts keywords from references, the user edits and recombines them, and the system generates ideas and sketches.
- Ideation tools that **generate many ideas, embed them and filter for diversity**, such as Luminate-style dimensional exploration of LLM outputs.
- Ad and poster generators that turn a concept into **an image plus copy laid out on a template**.

I couldn't match the exact combination to one paper, so I didn't build toward a remembered system. The influences that came from general familiarity with this genre, rather than from the design, are:
- the creative-marketing framing (brief, concept type, tagline, copy formats, mood board)
- reading `model_2 translate → numeric` followed by `tool_2 evaluate/select` as embed-then-diversity-filter
- treating r4 as keyword/theme labels on references
Everything else (attribute-vector "embeddings", SVG illustrations, card templates, the specific enums and prompts) was my own choice, shaped by the constraint that every model step had to go through the local Claude CLI.
