# NOTES — decisions the design did not determine

The design gives five process expressions and nothing else. The goal, the descriptions, the
representation descriptions, the references and the images are all empty. Every item below is
my own choice.

## What the system is for
- **Domain**: a personalised web-search assistant for finding *items* (products, places,
  services). I inferred this from `item_information`, `results_table`, `web_pages`, `search_query`
  and the memory representations (`user_knowledge`, `task_histories`). It works for any domain;
  the onboarding survey is aimed at shopping and lifestyle.
- **Name**: kept "System X" from the design.

## Process triggers and how the processes connect
- P1 (onboarding) runs on first visit, when no knowledge exists. You can redo it ("Redo
  onboarding"), which overwrites the histories and knowledge with new versions.
- P2 runs when you submit a search query. A search without onboarding is allowed after a confirm
  dialog.
- P3 (clarifying question) starts **automatically** as soon as P2 emits `search_task_1`, in
  parallel with the rest of P2. You can run more rounds ("Ask another clarifying question").
- P4 (exploratory question) runs **on demand** ("Ask me something new").
- P5 runs when you submit feedback under the results table. Feedback can be given once per
  search.
- Answers in P3 and P4 update the knowledge, but they **do not re-run the search**. The design has
  no step from `user_knowledge_2` back into P2's table. The next search uses the new knowledge.
- Versions: each `user_knowledge_n` and `task_histories_n` is stored as a numbered version with a
  reason. The UI shows the latest and has a version selector. Changed and added items are
  highlighted after each update.

## Representation contents and data formats
- `onboarding_survey`: 6 fixed questions (domains, price attitude, priorities, values, style,
  convenience). Some are multi-select, some single-select. Only options from the survey are
  accepted.
- `initial_preferences`: `{questionId, question, topic, value}`, one per ticked option.
- `task_histories`: `{id, createdAt, source: onboarding|search, task, interests[], feedback?}`.
  The onboarding entries are one pseudo-task per survey question, holding the picked options.
- `user_knowledge`: `{id, statement, topic ∈ 11 fixed topics, confidence 0–1, source, updatedAt}`.
- `search_task`: `{query, itemType, domain, constraints[], criteria[≤6], keywords[≤8]}`.
- `related_tasks`: `{taskId, similarity, reason}`. Ids must exist, similarity must be ≥ 0.3,
  and at most 5 are kept.
- `relevant_knowledge`: `{knowledgeId, reason}`, keeping only ids that exist.
- `inferred_interests`: 1–6 short phrases. Code drops any that repeat the task's own criteria or
  constraints.
- `web_pages`: `{url, title, snippet, html}`, with the HTML capped at 1.5 MB.
- `item_information`: `{title, url, site, description, price, rating, image, matches{column→snippet}}`.
- `results_table`: `{columns[{key,label,kind: fixed|criterion|interest}], rows[]}`. Rows are
  sorted by how many criterion or interest columns have supporting text. Criteria named like a
  fixed column (price, rating…) are dropped as duplicates.
- `question_candidates`: `{knowledgeId|null, attribute, options[{value, probability}]}`.
- `entropy_scores`: Shannon entropy in bits over the re-normalised option probabilities.
- `question_strategy`: `{format: single_choice|multi_choice|yes_no|open, framing, rationale}`.
- Questions: `{text, format, options[]}`. Code enforces that yes/no gets Yes and No, open gets no
  options, and a choice question with fewer than 2 options becomes open.
- Answers: `{selected[], text}`.
- `search_feedback`: `{overall 1–5, comment, itemRatings{rowId: up|down}}`.
- `knowledge_proposals`: new knowledge drafts. `proposal_confidences`: `{index, confidence, reason}`.
- `adopted_knowledge`: proposals with confidence **≥ 0.7** (the threshold is my choice). Merging
  skips statements that duplicate existing ones.

## Model steps
- Provider: the Claude Code CLI, behind `callModel()` in `server/model.js`. It runs `claude -p`
  with `--output-format json`, `--json-schema` (generated from the zod schemas), `--tools ""`,
  `--no-session-persistence`, `--strict-mcp-config` and `--setting-sources ""`, with `CLAUDECODE`
  removed and a temporary working directory. Every output is validated again with zod. A `mock`
  provider is used for tests.
- `model_1` = `sonnet` with a "reasoning component of a personalised search assistant" system
  prompt. `model_2` = `haiku` with a "matching component" system prompt. Both are configurable.
- Each operation has one prompt, built only from the representations in the state before it.
  The prompts are in the process files. Main wording choices:
  - knowledge statements are short and in the third person, with confidence about 0.8 for
    explicit picks;
  - `translate` keeps the user's own preferences out of `constraints`;
  - interests are short phrases that can be checked on a web page;
  - question candidates are value distributions with probabilities, so that entropy is meaningful;
  - P4 asks only about areas the knowledge does not cover;
  - P5 splits the update into a revision (no additions) followed by proposals, so the design's
    `modify` and `generate` stay separate.
- Model edits to knowledge are applied in code (`applyKnowledgeUpdate`). Unknown ids are ignored,
  so the model can't change items that don't exist.
- Not streamed token by token. Instead, every step's result is streamed to the UI as NDJSON, with
  a "running" state per step.

## Tools (deterministic)
- `tool_1 execute`: **Brave Search HTML**, fetched with `curl`, because both DuckDuckGo and Node's
  `fetch` were blocked, and Bing's result page for scripts used only the first word of a query.
  It sends 2 queries (first keyword phrase; item type + top inferred interest), waits 1.2 s
  between them, and retries a 429 twice with backoff. Brave links go through a JS redirect, so the
  target URL is rebuilt from the displayed breadcrumb. When the breadcrumb is prettified, the
  result stays a snippet-only row linking to the Brave redirect. Up to 10 pages, fetchable ones
  first.
- `tool_1 extract`: cheerio. It reads JSON-LD (Product, LocalBusiness, …), then OpenGraph and
  product meta tags. Regexes catch prices and "x out of 5" ratings. For each criterion or interest
  it takes the best page sentence by word overlap. The regex price is a heuristic and can be wrong
  on review pages.
- `tool_2`: entropy with re-normalisation; ties go to the earliest candidate.
- `tool_3`: compose, select and merge, as described above.

## UI, layout and styling
- Vanilla JS, HTML and CSS with no framework or build step, served by Express.
- Three columns:
  - left: "What I know about you" (knowledge cards with topic and source chips, a confidence bar,
    and the version selector), Task history, and Past searches (you can reopen them);
  - centre: the search box, step chips showing progress, the search-task card (must-haves,
    compare-on chips, knowledge used), interest chips, the results table (one column per criterion
    and per interest, 👍/👎 per row), the feedback form (stars and comment), and a "What I learned"
    summary listing adopted and rejected proposals with their confidence;
  - right: question cards (blue for clarifying, green for exploratory), radio buttons or
    checkboxes plus an optional text field, Skip, and a collapsible Pipeline trace with every
    step's raw output.
- The clarifying question shows why it is asked, with the target attribute and its entropy in bits.
- Neutral warm-grey palette, a blue accent, system font. The layout becomes one column below
  1100 px.

## Libraries and stack
- Node 20 and Express 5 (ESM), zod 4, cheerio. TypeScript is used only for checking JSDoc types
  (`tsc --checkJs`). Tests use `node:test`.
- Persistence: a single JSON file (`data/state.json`). There is a single user and no auth.

## Did the design remind me of a published system?
No single system. The design matches no specific paper I could name with confidence. Parts of it
resemble several lines of work I know:
- **Preference elicitation by clarifying questions chosen for information gain** (e.g. GATE,
  *Generative Active Task Elicitation*, Li et al. 2023, and Bayesian-experimental-design work on
  clarifying questions). The entropy step `tool_2` follows directly from the design. That the
  candidates are **value distributions with probabilities** is my choice, made so that entropy can
  be computed, and it comes from this background.
- **Criteria-based comparison tables for online decision-making** (e.g. Selenite, Liu et al.
  CHI 2024). Showing the results table with **one column per comparison criterion and one per
  inferred interest, each cell holding supporting text from the page**, is a choice shaped by
  this. The design only says "tabular".
- **Shopping web agents and agent memory** (WebShop; memory-augmented LLM agents that keep and
  revise a user profile). This influenced my reading of the whole system as item or product
  search, and my **revise-then-propose-then-score-then-threshold** memory update in P5. The steps
  themselves come from the design; the 0.7 threshold and the "no additions during revision" rule
  are mine.

Everything else comes from the expressions or from general engineering defaults, not from a
specific system: the survey content, the prompts, the layout, the Brave/curl search, and the
cheerio extraction.
