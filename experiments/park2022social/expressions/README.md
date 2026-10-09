# Community Simulator

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in `design.json` ("System X"). A designer
describes an online community; a model fills it with members, posts and threaded replies; the
designer revises the design and regenerates, explores "what if" replies, tries moderator
interventions, re-runs the community with different members ("multiverse"), and generates
alternative continuations of a thread.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # unit tests for the deterministic tool steps
npm run check        # syntax check of every source file
```

Requires the Claude Code CLI (`claude`) on `PATH`. Every model step goes through
`callModel()` in `server/llm.js`, which runs `claude -p --output-format json --json-schema …`
with `CLAUDECODE` removed from the environment. Environment variables: `SIM_MODEL` (default
`haiku`), `SIM_CONCURRENCY` (default 4 parallel CLI calls), `SIM_TIMEOUT_MS`, `PORT`,
`SIM_DATA_DIR` (default `./data`).

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(community_design_1)` | design form in `public/index.html`; `validateCommunityDesign` in `server/schema.js` |
| 1 | `[model expand]~` → `personas_1*` | `expandPersonas` (`server/processes.js`), prompt `composeExpandPrompt` (`server/prompts.js`) |
| 1 | `[tool compose]` → `post_prompts_1*` | `composePostPrompts` |
| 1 | `[model generate]~` → `posts_1*` | `generatePosts` (one CLI call per post prompt) |
| 1 | `[tool compose]` → `reply_prompts_1*` | `composeReplyPrompts` |
| 1 | `[model generate]~` → `replies_1*` | `generateReplies` (one call per post), validated by `validateReplies` (`server/tools.js`) |
| 1 | `[tool compose]` → `conversations_1*` | `composeConversation` |
| 1 | `[tool translate]` → `community_view_1` | `translateToView` (`public/app.js`), Community tab |
| 1 | `[human modify]` → `community_design_1` (loop) | "Save changes & regenerate" / "Regenerate"; every round and design version kept in the Rounds list |
| 2 | `[human select]` conversation + `utterance_1` | click a post/reply in the Community tab |
| 2 | `[human specify]` `responder_1` | What-if tab form |
| 2 | `[tool compose]` `scenario_prompt_1` | `composeScenarioPrompt` |
| 2 | `[model generate]~` `scenario_replies_1*` | `process2` |
| 2 | `[tool compose]` `whatif_conversation_1` | `branchConversation(…, 'append')` |
| 2 | `[tool translate]` `whatif_view_1` | `translateToView` in the What-if tab |
| 3 | `[human select]` `troll_reply_1` | click a reply in the what-if view |
| 3 | `[human specify]` `moderator_comment_1` | "Moderate this reply" form |
| 3 | `[tool compose]` `moderation_prompt_1` | `composeModerationPrompt` |
| 3 | `[model generate]~` `troll_responses_1*` | `process3` |
| 3 | `[tool compose]` `moderated_conversation_1` | `branchConversation` |
| 3 | `[tool translate]` `moderated_view_1` | "Moderated outcome" view |
| 4 | `[tool select]` `sampled_personas_1*` | `samplePersonas` (70 % of members per universe) |
| 4 | compose / generate / compose / generate / compose | `process4` → `simulateConversations` (same steps as process 1) |
| 4 | `[tool translate]` `community_views_1*` | universe cards next to the current round, Multiverse tab |
| 4 | `[human select]` `selected_community_view_1` | click a universe card (persisted via `/api/multiverses/:id/select`) |
| 5 | `[human select]` conversation + `utterance_2` | click a post/reply in the Community tab |
| 5 | `[human specify]` `multiverse_scenario_1` | Alternatives tab form |
| 5 | `[tool compose]` `multiverse_prompt_1` | `composeMultiversePrompt` |
| 5 | `[model generate]~` `multiverse_replies_2*` | `process5` (one call returning N alternatives) |
| 5 | `[tool compose]` `alternative_conversations_1*` | `branchConversation(…, 'replace')` |
| 5 | `[tool translate]` `alternative_views_1*` | side-by-side columns, Alternatives tab |
