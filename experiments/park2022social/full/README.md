# Simonline forum

![Screenshot of the rebuilt app](screenshot.webp)

Simonline forum is a tool for prototyping an online community before it exists. You describe a community goal, its rules, and some seed personas. A language model then expands the personas into synthetic members and simulates their posts and conversations. From there you can:

- revise the design and regenerate the community,
- ask what would happen if a troll, a member, or a moderator replied,
- add a moderator intervention,
- explore alternative universes, either for the whole community or for a single conversation.

The app is built from [`design.json`](design.json) (Human-AI grammar). The plan is in [PLAN.md](PLAN.md), and the decisions the design left open are in [NOTES.md](NOTES.md).

## Run

```bash
npm start            # http://localhost:3000, uses the local Claude Code CLI (claude -p)
npm run start:mock   # offline, deterministic fake model
npm test             # end-to-end tests of all 5 processes (mock model)
npm run check        # syntax check of all sources
```

Requirements:

- Node ≥ 18.
- For real generation, the `claude` CLI must be logged in.

Environment variables:

- `CLAUDE_MODEL` (default `haiku`)
- `MODEL_CONCURRENCY` (default 4)
- `MODEL_TIMEOUT_MS`
- `PORT`
- `MODEL_PROVIDER=mock`

There are no npm dependencies.

## Code layout

| file | role |
| --- | --- |
| `server/model.js` | `callModel()`, the single model boundary (Claude CLI with `CLAUDECODE` removed), plus JSON extraction and a validate-and-retry wrapper |
| `server/prompts.js` | the `[tool compose]` steps that build prompts |
| `server/pipeline.js` | the processes (model steps and orchestration) |
| `server/conversation.js` | the conversation graph and the `[tool compose]` steps that build conversations |
| `server/validate.js` | validation of human inputs and generative outputs |
| `server/index.js` | the HTTP API. Multi-step generation streams NDJSON progress |
| `public/app.js` | UI state and the human steps |
| `public/render.js` | the `[tool translate]` steps: graph → forum view |

## Design → code map

**Process 1 — Generate and revise community** (`POST /api/community`)

| step | code |
| --- | --- |
| `[model expand]~` community_design → personas* | `expandPersonas` (server/pipeline.js), prompt `composePersonaPrompt` |
| `[tool compose]` → post_prompts* | `composePostPrompts` (server/prompts.js) |
| `[model generate]~` → posts* | `generatePosts` |
| `[tool compose]` → reply_prompts* | `composeReplyPrompts` |
| `[model generate]~` → replies* | `generateReplies` |
| `[tool compose]` → conversations* | `composeConversations` (server/conversation.js) |
| `[tool translate]` → community_view | `renderCommunity` (public/render.js) |
| `[human modify]` → community_design (loop) | design form plus "Regenerate with revised design". Each round becomes a design revision you can restore from a dropdown (`generateCommunity`, public/app.js) |

**Process 2 — What-if persona response** (`POST /api/whatif`)

| step | code |
| --- | --- |
| `[human select]` utterance | the "What if…" button on any post or reply (`openPanel`) |
| `[human specify]` responder | the responder form: Troll / Another member / Moderator / Custom (`responderForm`, `readResponder`) |
| `[tool compose]` scenario_prompt | `composeScenarioPrompt` |
| `[model generate]~` scenario_replies* | `generateScenarioReplies` |
| `[tool compose]` whatif_conversation | `composeBranch` |
| `[tool translate]` whatif_view | `renderConversation` in `whatifCard` |

**Process 3 — What-if moderator intervention** (`POST /api/moderate`)

| step | code |
| --- | --- |
| `[human select]` troll_reply | the "Moderate this reply" button on simulated replies |
| `[human specify]` moderator_comment | the moderator textarea |
| `[tool compose]` moderation_prompt | `composeModerationPrompt` |
| `[model generate]~` troll_responses* | in `moderate` (server/pipeline.js) |
| `[tool compose]` moderated_conversation | `composeBranch` (with the moderator node) |
| `[tool translate]` moderated_view | "After moderator intervention" block |

**Process 4 — Community alternatives** (`POST /api/community/alternative`)

| step | code |
| --- | --- |
| `[tool select]` sampled_personas* | `samplePersonas` |
| `[tool compose]` / `[model generate]~` posts and replies | the same functions as P1, run on the sampled personas (`generateCommunityAlternative`) |
| `[tool compose]` multiverse_conversations* | `composeConversations` |
| `[tool translate]` community_views* | the community tabs (`communityTabs`) |
| `[human select]` selected_community_view | clicking a tab |

**Process 5 — Conversation alternatives** (`POST /api/alternatives`)

| step | code |
| --- | --- |
| `[human select]` / `[human specify]` | the "Multiverse" button plus the responder form, with the number of alternatives |
| `[tool compose]` multiverse_prompt | `composeScenarioPrompt(…, variation)` |
| `[model generate]~` ×K | `conversationAlternatives` |
| `[tool compose]` alternative_conversations* | `composeBranch` ×K |
| `[tool translate]` alternative_views* | the stacked columns in `multiverseCard` |
