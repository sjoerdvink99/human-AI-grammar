# NOTES — decisions the design did not determine

The design gives only the nine expressions: no name, goal, description, representation
descriptions, references or images. So everything below beyond the step structure is my own choice.

## Interpretation of the whole

- **What the system is for.** From the identifiers (`scholar_url`, `papers`, `paper_topics`,
  `topdown_perspective`, `bottomup_perspective`, `slide_deck`) I read it as: helping a researcher
  build a *research perspective* (the overarching story of their body of work) from their publication
  record, for a purpose stated in `intent` (job talk, research statement, …), and turning it into slides.
- **How the processes fit together.** They are tabs/modes of one app: 1 Papers → 2a Top-down (processes
  2 and 3) and 2b Bottom-up (processes 4 and 5) as two independent routes from the same selected papers → 3 Slides
  (processes 6, 7 and 8 side by side) → 4 Deck (process 9). Tabs unlock once their inputs exist.
- **Triggers.** No process has a description, so: steps that follow a human step run when a button is
  pressed; the non-human chain in process 2 (generate → translate → evaluate → select) runs
  automatically after "Generate candidates"; in process 6/7, illustration → compose runs as one
  action; in process 8, compose runs when the rationale is accepted.
- **Loops (processes 3 and 5)** end when the user stops refining. Every round is pushed onto a
  version history (with origin: spark / generated / edited / refined / restored) that can be viewed and restored.

## Data formats (representation contents I inferred)

| identifier | chosen format |
|---|---|
| scholar_url | URL string. Supported: Google Scholar profile (HTML scrape), Semantic Scholar author (Graph API), DBLP pid (XML); `demo` = bundled fictional 15-paper profile |
| intent | free text, with quick-pick chips (job talk, research statement, grant overview, thesis intro) |
| papers | `{id, title, authors, venue, year, citations, url?, abstract?}`; ids are `p1…pn` |
| paper_topics | `{topics: string[], assignments: {paperId: string[]}}`; model asked for 4–8 topics, 1–3 per paper; unknown topics dropped in validation |
| selected_papers | list of paper ids (min. 2), "confirmed" with a button before downstream tabs unlock |
| framework_1/2 | one of 5 fixed values: problem-driven, thematic pillars, chronological arc, methods-to-impact, vision-first |
| perspective (candidate/topdown/bottomup) | `{title, oneLiner, narrative, themes:[{name, description, paperIds}], futureDirections[]}` |
| embeddings | 20-dim vectors in [0,1] (see below) |
| scores | distinctiveness = mean cosine distance to the other candidates |
| sparks | 3 candidates chosen by greedy max-min cosine distance, seeded with the highest score |
| locked_fields | boolean per perspective field (title, oneLiner, narrative, themes, futureDirections) |
| paper_grouping | `{groups:[{name, paperIds}]}`, starts with two empty groups "Group A/B"; ungrouped papers are left out |
| slide_request | one of: overview, themes, future |
| illustration | sanitized SVG (520×520 viewBox) |
| rationale_strategy | one of: chronological, methodological, problem → solution, convergence |
| rationale | 3–5 sentences, ≤ ~90 words (rejected above 140 words) |
| rationale_confirmation | Accept (→ compose) or Regenerate (→ new rationale) |
| slide_1/2/3 | 1280×720 SVG; one current slide per source, regenerating replaces it |
| chosen_slides | ordered list of slide ids (checkboxes + ↑/↓) |
| slide_deck | standalone HTML file with one SVG per section, arrow-key navigation, print CSS for PDF |

## Enforcement of constraints (in code, not only in prompts)

- Every model output is parsed as JSON and validated; on failure the call is retried once with the error fed back.
- Perspectives may only cite paper ids that were in their input (others dropped).
- Refinement: locked fields are copied back from the input after the model returns, so locks hold even if the model ignores them. Refining with all fields locked is refused.
- Bottom-up: themes are forced to match the user's groups one-to-one, and each theme's `paperIds` is overwritten with the user's group.
- Illustrations: `<script>`, `<foreignObject>`, `on*` handlers and external hrefs are stripped; size capped.
- Slides are shown via `<img src="data:…">`, so generated SVG never runs in the page.

## Model steps and prompts

- Provider: one function, `callModel()` in `server/llm.ts`, which spawns `claude -p --output-format json --model <alias> --append-system-prompt <role prompt>`
  with `CLAUDECODE` removed from the environment, built-in tools disallowed, prompt on stdin, cwd in a temp directory, 4-minute timeout.
- Distinct roles: `model_1` = `sonnet` ("research-communication assistant, never invents papers"), `model_2` = `haiku`
  ("embedding function"), `model_3` = `sonnet` ("scientific illustrator, flat SVG"). All three can be changed with env vars.
- **model_2 translate (embeddings).** The CLI has no embedding endpoint, so model_2 scores each candidate on 20
  named semantic axes (e.g. "human-centered", "systems", "vision", "problem-focused framing"), giving a 20-dimensional vector.
  This is a stand-in for a real embedding model behind the same function signature (`embedTexts(texts) → number[][]`).
- **model_3 generate (illustration).** No image model is available, so model_3 draws an SVG illustration. That fits the `visual` medium and lets the slide compose step place it as a vector image.
- One prompt per operation, built only from the preceding state: e.g. refinement sees only the perspective and the locks (not the paper list),
  the rationale sees only the bottom-up perspective and the strategy, and the rationale slide is composed from the rationale text alone.
- Number of top-down candidates: 8. Number of sparks: 3.

## Layout and styling

- Dark left sidebar with numbered steps (✓ when done) and the intent shown below; main area holds white cards on a warm-grey background; accent blue `#2f5bd3`. No UI library, plain CSS.
- Papers: sticky topics panel on the left (rename in place, delete, add, click to filter, "revert to suggested topics"); paper list on the right with checkboxes and topic tags (click to toggle; unassigned tags appear on hover).
- Top-down: framework cards → three spark cards side by side with a distinctiveness bar → collapsible table of all candidates with scores.
- Perspective editor: one form per field, each with a 🔒/🔓 toggle; editing a field auto-locks it (can be unlocked); "Save edits" and "✦ Refine unlocked fields"; version history in a `<details>`.
- Bottom-up: Kanban-style board (Ungrouped + group columns), drag and drop plus a per-paper group menu; group names editable inline.
- Slides: two columns (top-down / bottom-up) with slide-kind choices and preview; rationale panel below with Accept / Regenerate.
- Slide look: off-white background, blue left bar, text left, illustration in a white rounded frame on the right; rationale slide in a large-quote style.

## Libraries and infrastructure

- React 18 + Vite + TypeScript, Express 5 backend, `cheerio` for HTML/XML parsing, `tsx` to run TS server, `concurrently` for dev, `vitest` for tests.
- Persistence: a single project in `localStorage`; no accounts or database. The server holds no state.
- Tests: unit tests for tool_2, tool_3 and output validation (`tests/tools.test.ts`). Verified end to end with the real CLI by clicking through all nine processes in headless Chromium (screenshots in `docs/screenshots/`).

## Known limitations

- Google Scholar scraping is brittle (CAPTCHAs, rate limits) and returns no abstracts; Semantic Scholar provides abstracts.
- The "embeddings" are coarse (20 axes from an LLM), so distinctiveness scores are close together (≈0.08–0.15 in tests).
- Slide text wraps by an approximate character count, not measured text width.

## Did the design remind me of a specific published system?

Not with confidence. I don't recognise a specific published system that combines a Scholar profile, topic tagging, top-down vs bottom-up research
perspectives, field locking and slide generation, and I did not look one up. Some parts remind me of prior work:

- The word **"sparks"** made me think of *Sparks: Inspiration for Science Writing using Language Models* (Gero, Liu & Chilton, DIS 2022), which
  generates short inspirational sentences for science writing. That association shaped how I present sparks: a few short, inspirational candidate
  cards rather than full drafts, with the one-liner emphasised. Nothing else in the build comes from that paper.
- **Generate many → embed → pick a diverse subset** is a common pattern in LLM ideation tools (e.g. work on diversity-aware idea generation such as
  Luminate, Suh et al. 2024). My use of greedy max-min diversity as `tool_2 select`, and of "distinctiveness" as the `tool_2 evaluate` score,
  comes from that general knowledge rather than from the design, which only says that a tool evaluates embeddings into scores and selects sparks.
- **Locking fields while the model regenerates the rest** resembles common "lock and reroll" interactions in generative design tools. That
  general familiarity led me to auto-lock fields the user edits.

Everything else (the five frameworks, slide kinds, rationale strategies, the perspective schema, the layout) was invented for this build.
