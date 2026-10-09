# Implementation notes

The design gave only five expressions: no goal, no descriptions, no representation
definitions, no references and no images. Everything below was decided by me.

## Interpretation

- **What the system is.** From the identifiers (community_design, personas, posts, replies,
  troll_reply, moderator_comment, multiverse) I read it as a tool for designers of online
  communities to prototype a community by simulating its members and their discussions.
- **Process roles.** P1 = main simulation with an edit-and-regenerate loop; P2 = "what if a
  given member replied here"; P3 = a moderator intervention on a reply inside a what-if
  conversation; P4 = re-run the whole community several times with sampled members; P5 =
  several alternative continuations from one utterance.
- **Triggers.** No process had a description, so all are triggered by explicit buttons.
  P3 starts only from a what-if conversation (as the expression says) — moderation is offered
  in the What-if tab, not on the base community.
- **Loop in P1.** "Save changes & regenerate" stores a new design version (or reuses the
  latest if unchanged) and starts a new round; all rounds stay in the sidebar for comparison.
- **P4 `[human select]`** just opens the chosen universe in full; it does not replace the
  current round (that would be a step not in the design).
- **P5 `[tool compose]`** keeps only the path from the post to the selected utterance and
  replaces everything after it; P2/P3 append to the full conversation instead.
- `selection` representations (utterance, troll_reply) are node ids into a conversation.

## Data formats

- `community_design`: `{name, goal, rules[], seedMembers[], personaCount (3–30, default 10),
  postCount (1–12, default 5), repliesPerPost (1–10, default 4)}`. The member/post/reply counts
  are my addition so the size of a run is controllable.
- `persona`: `{id, username, description}` — the description is prose (medium language).
- `post`: `{id, author, title, body}`.
- `conversation` (graph): `{id, nodes:[{id, parentId, author, text, title?, kind}]}` with
  `kind ∈ post | reply | whatif | moderator | moderated | alternative`; branches add
  `branchOf, anchorId, label`.
- `responder`: `{username, description, followUps}`; `multiverse_scenario`:
  `{alternatives (2–5), repliesPerAlternative, direction}`.
- Model replies: `{author, replyTo, text}` where `replyTo` is an existing node id or `new-N`.

## Validation of generative output

- All model calls use `--json-schema` structured output; failure to validate triggers one retry.
- Reply authors must be in the allowed member list (plus the responder in P2); replies from
  anyone else are dropped in code, not just discouraged in the prompt. Unknown `replyTo`
  values fall back to the anchor node. In P2 the first reply must be by the responder.
- Personas are deduplicated by username; fewer than 3 valid personas is an error.
- If a single post's reply call fails, the run continues with that post unanswered.

## Model prompts

One system prompt per model operation (`server/prompts.js`: expand, post, reply, scenario,
moderation, multiverse). Each user prompt includes the community name, goal and rules plus
only the representations in the preceding state (personas for posts; the post and a sampled
pool of repliers for replies; the conversation text with node ids for what-if/moderation;
the path to the utterance for alternatives). Prompts ask for realistic, varied behaviour
including rule-breaking members. Reply prompts pick `repliesPerPost` random repliers plus the
original poster.

## Libraries and infrastructure

- Node 20, Express 4, vanilla JS frontend with no build step, `node:test` for tests.
- Model: Claude Code CLI, `haiku` by default for speed (env `SIM_MODEL`), max 4 concurrent
  calls, 180 s timeout, run in the OS temp dir with no tools, no settings and no session
  persistence.
- Long generations run as in-memory background jobs polled every 1.2 s; the status bar
  shows the current stage, and P1 shows personas/posts as they arrive.
- Persistence: a single JSON file `data/store.json` (designs, rounds, what-ifs, moderations,
  multiverses, alternatives). Jobs are not persisted across restarts.

## Layout and styling

- Two columns: left sidebar with the design form, the round list and the member list; main
  area with tabs Community / What if… / Alternatives / Multiverse.
- Community view styled like a forum (Reddit-like): `u/` usernames, post cards with titles,
  nested replies with a left guide line; hovering an author shows their persona.
- Clicking any post/reply selects it (yellow highlight) and shows a sticky selection bar with
  "What if someone replied here…" and "Alternative continuations…".
- New content is colour-coded: blue = what-if, green = moderator / moderated replies,
  purple = alternatives, with small badges.
- What-if form can prefill the responder from an existing member. Multiple what-if scenarios,
  moderations, alternative sets and multiverse runs per round are kept and switchable as chips.
- Alternatives: the shared thread is shown once, then the divergent replies side by side.
- Multiverse: a compact summary (post titles, reply counts) of the current round next to
  each universe; clicking a universe opens its full feed below.
- Default example design prefilled on first load (a beginner gardening community).
- Orange accent, system font, light theme only.

## Does this resemble a published system?

Yes. The design strongly reminded me of **Social Simulacra** (Park et al., UIST 2022), the
system that uses a large language model to populate a prototype social computing system
with generated members, posts and replies so designers can test community goals and rules
before launch. Its features "WhatIf" (inject a reply by a specified persona and see the
reaction) and "Multiverse" (regenerate to see the range of possible outcomes) match
processes 2, 4 and 5, and its interface was styled like Reddit (it was nicknamed SimReddit).

Choices that came from that knowledge rather than from the design:

- The overall framing as a community-design prototyping tool, and the design record fields
  **goal, rules and seed member descriptions** (the paper's inputs were community goal,
  rules and member personas).
- **Reddit-like styling** (`u/` usernames, `r/` community name placeholder, threaded replies).
- The tab names **"What if…"** and **"Multiverse"**.
- Interpreting `responder_1` as a persona description (e.g. a troll) and the moderation
  step as testing how a troll reacts to a moderator.
- Expanding a few seed persona descriptions into many generated members.

My implementation does not follow the paper's prompting technique (it used GPT-3 completion
prompts); the prompts, JSON formats, sampling fraction, sizes and UI layout are my own.
