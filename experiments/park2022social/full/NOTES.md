# Implementation notes: decisions the design left open

The design contains processes, a goal, and a description. Its `representations`, `references`, and `images` are empty, so everything below was my choice.

## Stack and libraries
- **Backend:** Node ≥18 with only built-in modules (`node:http`, `child_process`). There are no npm dependencies, so nothing needs installing.
- **Frontend:** vanilla ES modules, a small `el()` DOM helper, and hand-written CSS. There is no framework and no build step.
- **Tests:** `node --test`, running against a deterministic mock model (`MODEL_PROVIDER=mock`). The UI was also driven once with Playwright from a scratch directory outside the repo. Playwright is not a project dependency.
- **"Type checker":** there is no TypeScript. `npm run check` runs `node --check` on every file, and runtime validation lives in `server/validate.js`.

## Model provider
- **One function.** `callModel(prompt, {system})` in `server/model.js` is the only model call. It spawns `claude -p --output-format json --model haiku --tools "" --no-session-persistence --system-prompt …`, removes `CLAUDECODE` from the environment, sends the prompt on stdin, and reads `result` from the JSON.
- **Model and limits.** The model is `haiku` because one community takes 1 + numPosts + numPosts calls; change it with `CLAUDE_MODEL`. At most 4 calls run in parallel, and each call times out after 180 s.
- **Structured output.** The prompts ask for JSON. `extractJSON` tolerates code fences and surrounding prose. `callModelJSON` validates the result and retries once, telling the model what was wrong.
- **Temperature (P5).** The design says P5 samples at increased temperature, but the CLI has no temperature flag. Instead, K independent calls each carry "alternative #i of K, seed N, explore a plausibly different direction" in the prompt.

## Data formats (representations)
- **community_design:** `{name, goal, rules[], seedPersonas[], numPersonas (2–40, default 10), numPosts (1–12, default 4), repliesPerPost (1–10, default 4)}`. The goal is required.
- **personas:** `{id, username, description}`. Usernames are normalised to lowercase snake_case and made unique.
- **posts:** `{id, author, title, body}`.
- **replies:** `{author, text, replyTo}`. `replyTo` is 0 for the anchor (the post) or the 1-based index of an earlier reply in the same batch, which is how a thread becomes a tree.
- **conversations (graph):** `{id, nodes:[{id, parentId, author, title?, text, kind}]}`, a tree whose root is the post. `kind` is one of post, reply, whatif, moderator, response, and drives the colour coding.
- **whatif, moderated, and alternative conversations:** these keep only the path from the post to the selected utterance, then add the new branch. Sibling replies are dropped so the scenario stays focused. They also record `sourceId` and `anchorId`.
- **responder:** `{type: troll|member|moderator|custom, username?, description}`.
  - A "member" responder uses the selected persona's description.
  - Troll and moderator get editable default descriptions.
  - If no username is given, one is invented, such as `troll_149`.
- **Output validation:**
  - Reply authors in community threads are forced into the participant list composed for that thread.
  - The first scenario reply is forced to come from the responder.
  - The first response to moderation is forced to come from the author of the moderated reply.
  - Scenario outputs are capped at 4 replies and moderation outputs at 3.
  - Text lengths are capped.

## Process interpretation
- **P1, reply generation.** "Successive replies" are generated with one call per thread (reply_prompts* has one prompt per post), and that call returns an ordered list of replies. I chose this over one call per reply for latency.
- **P1, participants.** Each thread's participants are 2–4 random personas, plus the original poster, who may reply back.
- **P1 loop.** Each "Regenerate with revised design" creates a new *design revision*. Earlier revisions, with their communities, stay selectable in a dropdown.
- **P4.** `samplePersonas` draws a random 50–80% subset (at least 2) of the original community's personas. The posts and replies then reuse the same compose and generate functions under the same design. Each alternative becomes a tab ("Original", "Alternative 1", …), and clicking a tab is the human select step.
- **P2/P5 trigger.** Every post and reply shows "What if…" and "Multiverse" when you hover over it. Both open the same responder form in the right-hand panel; P5 adds a "Number of alternatives" field (2–6, default 3).
- **P3 trigger.** Every simulated reply inside a what-if result (and every response to a moderator) has a "Moderate this reply" button. P3 is reachable only after P2, as the design says.
- **Prompt context.** The scenario, moderation, and multiverse prompts include only the conversation path, the responder, and the persona. They leave out community_design, because the design's compose steps drop it from the state.
- **Generation states (`~`).**
  - A header status bar shows a spinner and the current stage, streamed as NDJSON (personas → post prompts → posts → reply prompts → replies → conversations).
  - Personas appear in the left column as soon as they have been expanded.
  - Errors appear in the status bar and can be dismissed.
  - What-if results can be regenerated or discarded.
- **Persistence.** All state lives in the browser's localStorage. The server is stateless.

## Model prompts (summary; full text in `server/prompts.js`)
- **System prompt:** "You simulate members of an online community for a community designer who is prototyping it. Write realistic, varied, in-character forum text…". JSON-only instructions are appended.
- **Persona expansion:** the design block and the seeds. It asks for N members: some close to each seed, plus variations (newcomers, experts, lurkers, people who disagree, a few who may not follow the rules), each with a 1–2 sentence description.
- **Post:** "You are {username}. {description}. Write one new top-level post…", returning `{title, body}` (under 120 words).
- **Reply thread:** the post plus a participant list. It asks for N successive replies, each with `replyTo`.
- **What-if / multiverse:** the conversation path, then "What if this participant now replies…", the responder's reply, and 1–2 follow-ups. Multiverse adds the variation note.
- **Moderation:** the path and the moderator comment, then "simulate how {author} might respond — apologize, comply, argue, or escalate", plus one optional reaction from another participant.

## Layout and styling
- **Three columns:** the design form and member list on the left; the community tabs and the forum (nested, indented threads with coloured avatars) in the centre; simulations on the right.
- **Colour coding:**
  - orange for what-if replies,
  - green for moderator comments,
  - purple for responses to moderation,
  - a yellow outline on the selected utterance.
- **Multiverse alternatives** are stacked vertically in the right panel because it is narrow.
- **Example design.** The form starts pre-filled with an example community ("Urban Gardeners") so the tool can be tried immediately.

## Did the design remind me of a published system?
Yes. It clearly matches **Social Simulacra / "SimReddit"** (Park et al., UIST 2022, "Social Simulacra: Creating Populated Prototypes for Social Computing Systems"). The design's "What-if" processes and its `multiverse_*` identifiers correspond to that paper's WhatIf and Multiverse features, and it also has goal, rules, and seed personas expanded into generated members. I did not look anything up, and the processes in the design already specify most of the structure.

Choices I took from my memory of that paper rather than from the design:
- **The "Multiverse" button label** and the pairing of "What if…" and "Multiverse" as per-utterance actions. The design only implies these through its identifiers (`multiverse_*`, `whatif_*`).
- **Reddit-like presentation:** nested, indented threads with usernames as lowercase handles.
- **Persona descriptions** as short one- or two-sentence third-person bios with a username.
- **Persona expansion defaults.** The instruction to include members who may not follow the rules is my own heuristic, but it is in the spirit of the paper's goal of surfacing antisocial behaviour.

The rest came from the design or is my own invention:
- The responder types (troll, another member, moderator) are given in the design's process descriptions.
- The NDJSON streaming, design revisions, the batched reply generation per thread, the path-only what-if branches, the seed-based approximation of temperature, and the example community are my own choices, not drawn from the paper.
