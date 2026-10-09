# NOTES — decisions the design did not determine

The design fixed the processes, actors, operations, representation types and short descriptions of each representation. Everything below was my choice.

## Stack and libraries
- **Backend:** Node 20 + Express 5, plain ESM JavaScript with no build step. **Frontend:** one static page with vanilla JS modules (`public/app.js`), no framework or bundler. Reason: the repo was empty and a small stack is enough.
- **Validation:** Ajv checks every model output against its JSON schema, then hand-written validators in `server/schemas.js` apply the representation constraints: distinct short interests, 3–5 distinct options per question, confidences clamped to [0,1], ids that must refer to items that exist, and preferences that must have both content and scope.
- **Tests:** `node:test`, covering only the deterministic parts. Model steps were checked by running the app end to end, not by unit tests.
- **There is no type checker.** The code is plain JS, and `npm run check` only checks syntax.

## Model provider (model_1, model_2)
- All model calls go through `callModel()` → `runProvider()` in `server/llm.js`. That function runs `claude -p <prompt> --output-format json --json-schema <schema> --tools "" --system-prompt <role prompt> --model <m>` with `CLAUDECODE` removed from the environment, and reads `structured_output` from the result. There is one retry, with the validation error added to the prompt.
- **model_1** (language model): `sonnet` by default, with a system prompt that sets it up as the reasoning part of a personalized search agent.
- **model_2** ("embedding model"): with no API key there is no embedding endpoint, and the instructions say every model step must use the CLI. So model_2 is the same CLI set up as a similarity scorer: `haiku`, with a system prompt telling it to act like a sentence-embedding model and return a score in [0,1] for each candidate. Related tasks are those scoring ≥ 0.5, top 5. A real embedding model with cosine similarity would drop in behind `matchRelatedTasks()`.
- **Prompts:** one per operation, written by me (see `server/processes/*.js`). Each prompt includes only the representations in the state before its step.

## Data formats
- `onboarding_survey`: 8 fixed search goals (checkboxes) and 5 fixed items (laptop, hotel, restaurant, headphones, online course), each with 8 options to tick plus a free-text "anything else". I chose all of the content.
- `task_histories`: `{id, source: onboarding|search, query, searchTask, inferredInterests, results, feedback{wanted,unwanted,notes}, createdAt}`. Onboarding answers become one **seed task history per item**; this is how I read "tool_3 compose" in process 1.
- `user_knowledge`: `{id, content, scope, confidence, origin, updatedAt}`. Every commit saves the previous version in `knowledgeVersions` (shown in the "Version history" panel).
- `search_task`: `{itemType, goal, constraints[], searchQueries[1–3]}`.
- `question_candidates`: `{knowledgeId, applicability 0–1, reason}`. Candidates below 0.2 applicability are dropped. "Applicable" means at least 0.2.
- `entropy_scores` (tool_2): `H(confidence) + H(applicability)` using binary entropy in bits (range 0–2). The two parts are kept and shown separately; the candidate with the highest total is chosen. Only the word "entropy" came from the design; the formula is mine.
- `question_strategy`: `{aspect: content|scope|both, rationale}`.
- Questions: `{question, explanation, options[3–5]}`. Answers: `{selected (one option), details}`. Only one option can be chosen (radio buttons).
- `search_feedback`: 👍/👎 on each inferred-interest column of the results table, plus a free-text note.
- **Overlap criterion** (named in the design but not defined): a proposal is adopted if at least 2 of its supporting task ids are among {current task, related tasks}, its confidence is ≥ 0.6, and its token-Jaccard overlap with every existing preference (content + scope) is < 0.5.

## tool_1 (browser automation)
- Playwright 1.64, chosen because it matches the locally cached Chromium build. Search runs through **Startpage**, with Bing as a fallback: in testing, Bing gave headless Chromium unrelated results ("best" dictionary pages). Up to 3 queries are run; up to 9 pages are loaded in parallel and the first 6 that load are kept. Pages with titles like "Just a moment…" or "Access denied", or with less than 5 KB of HTML, are discarded. Social sites and Reddit are skipped.
- `web_pages` (formal): the live DOM of each page, shown in the UI as the list of visited URLs with DOM size.
- `tool_1 extract` is deterministic as the design requires, with no model involved. It collects text blocks (p, li, td, dd, headings) from the DOM and, for each inferred interest, keeps the passage with the most keyword matches (with a small bonus for passages containing numbers). **The result is rough:** many cells say "not found", and the "items" are web pages (review articles, threads), not individual products. This is the main quality limit of a tool-only extract step.
- `results_table`: rows = pages (titles cleaned up), columns = `Item`, each inferred interest, `Source`.

## Orchestration and triggers
- Long steps run as **jobs** that record the status of each transformation. The UI polls every second and shows each step as `[actor op] → output` (running, done, skipped, or error). This is how loading states for `~` steps are shown. There is no streaming.
- Processes 3/4 start as soon as `search_task_1` exists and run alongside the rest of process 2, so the question can appear while the browser is still working. With ≥2 candidates, process 3 runs; otherwise process 4 runs and the tool_2 and strategy steps are marked "skipped".
- Knowledge updates (an answered question, and the feedback in process 5) run **one at a time behind a lock**. In testing, running them concurrently lost an update. With the lock, process 5 starts from `user_knowledge_2` when the answer was given first, as the connections in the design specify.
- Process 5 saves the result of its `model_1 modify` step immediately as its own version (user_knowledge_3), then adds the adopted proposals as a separate version (user_knowledge_4).
- Each question takes one answer, and each search takes one feedback submission. The user can skip a question. "Refine this query" copies the query back into the search box; a new search starts a new round. Earlier rounds stay visible below, and earlier questions are listed under "Earlier questions".
- Process 1 runs on first launch (no stored onboarding) and again from "Redo setup". Redoing setup replaces the seed histories and adds a new knowledge version. "Reset all data" clears the store.
- Searches in progress and open questions live only in server memory. Knowledge, histories and versions are saved to `data/store.json`.

## Layout and styling
- Three columns. Left: "What I know about you", a card per preference with a confidence bar, and changed or new cards highlighted with their previous values. Centre: search box, the current round (task summary, inferred-interest chips, a "Why these interests?" section showing applicable preferences and similar tasks, visited pages, the results table with 👍/👎 in the column headers, and feedback). Right: the question panel ("How I chose this question" shows candidates, entropy bars, the target and the strategy, then the multiple-choice card with a details field).
- Neutral grey/white theme with a blue accent, green for wanted and red for unwanted columns. System font.
- **Additions the grammar does not list:** "Version history", "Skip question", and a Retry button when a search fails. None of these adds a transformation.

## Did the design remind me of a specific published system?
The design is anonymised as "System X", and I cannot name one published system I am confident it describes. It is close to several lines of work I know:
- research on asking clarifying questions in conversational search (for example Aliannejadi et al., SIGIR 2019, "Asking Clarifying Questions in Open-Domain Information-Seeking Conversations");
- LLM preference elicitation guided by uncertainty or information gain (for example GATE, Li et al. 2023, "Eliciting Human Preferences with Language Models"; "Uncertainty of Thoughts", Hu et al. 2024);
- LLM agents with long-term user memory, and web agents that drive a browser.

It reads like a recent CHI/UIST/CSCW-style paper on personalized web search agents with "cross-task" user knowledge, but I do not remember its name or details, and I did not look it up.

Choices that came from this background rather than from the design:
- using **binary entropy over a confidence-like probability** as the uncertainty measure, and splitting it into a content part (stored confidence) and a scope part (applicability to the current task). The second part follows the design's distinction between "content" and "applicability scope", but the formula comes from the general uncertainty-driven elicitation literature;
- showing the user **why** a question is asked (an explanation plus the visible entropy scores), following common practice in mixed-initiative interfaces. The design did ask for "an explanation" in the question itself.

The other choices are my own defaults, not taken from a known system: the survey items, the Startpage scraping, the keyword-based extraction, the overlap criterion thresholds, the layout and the prompts.
