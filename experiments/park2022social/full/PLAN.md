# Plan — Simonline forum (System X)

The design has no images, references, or representation descriptions, so the contents below are inferred from the goal and the process descriptions. (In this experiment the plan is accepted with its recommended defaults rather than confirmed by the user.)

## Stack (empty repo → minimal)
- Backend: Node ≥18, no dependencies (`node:http`), ES modules. `server/`
- Frontend: static HTML + vanilla JS modules + CSS, served by the backend. `public/`
- Model: one function `callModel()` in `server/model.js` that shells out to `claude -p --output-format json` (CLAUDECODE env var removed). `MODEL_PROVIDER=mock` swaps in a deterministic fake for tests.
- Tests: `node --test` (no deps).
- State: the client owns the application state (it is persisted to localStorage). The server is stateless and exposes one endpoint per process.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| community_design | record (instruction) | `{name, goal, rules[], seedPersonas[], numPersonas, numPosts, repliesPerPost}` | public/app.js (form), server/validate.js |
| personas | language* | `{id, username, description}` per synthetic member; the description is prose | server/pipeline.js |
| post_prompts / multiverse_post_prompts | language* | one prompt string per post | server/prompts.js |
| posts / multiverse_posts | language* | `{id, author, title, body}` | server/pipeline.js |
| reply_prompts / multiverse_reply_prompts | language* | one prompt per post thread | server/prompts.js |
| replies / multiverse_replies | language* | `{author, text, replyTo}` | server/pipeline.js |
| conversations | graph* | tree `{id, post, nodes:[{id,parentId,author,text,kind}]}` | server/conversation.js |
| community_view | visual | forum rendering of the conversations | public/render.js |
| conversation, utterance | graph + selection | chosen conversation + `{conversationId,nodeId}` | public/app.js |
| responder | record | `{type: troll|member|moderator|custom, personaId?, description}` | public/app.js |
| scenario_prompt | language | composed prompt | server/prompts.js |
| scenario_replies | language* | continuation replies | server/pipeline.js |
| whatif_conversation / whatif_view | graph / visual | the conversation up to the utterance plus the new branch | server/conversation.js, public/render.js |
| troll_reply, moderator_comment | selection / language | node in the what-if conversation; the moderator's text | public/app.js |
| moderation_prompt, troll_responses | language / language* | | server/prompts.js, server/pipeline.js |
| moderated_conversation / moderated_view | graph / visual | | server/conversation.js, public/render.js |
| sampled_personas | language* | random subset of personas | server/pipeline.js (`samplePersonas`) |
| community_views / selected_community_view | visual* / visual | tabs, one per community universe | public/app.js |
| multiverse_scenario, multiverse_prompt | record / language | scenario + K | public/app.js, server/prompts.js |
| alternative_conversations / alternative_views | graph* / visual* | K continuations shown side by side | server/conversation.js, public/render.js |

## Transformations

| process | step | code |
| --- | --- | --- |
| P1 | [model expand]~ design → personas | `expandPersonas` server/pipeline.js |
| P1 | [tool compose] post_prompts | `composePostPrompts` server/prompts.js |
| P1 | [model generate]~ posts | `generatePosts` |
| P1 | [tool compose] reply_prompts | `composeReplyPrompts` |
| P1 | [model generate]~ replies | `generateReplies` |
| P1 | [tool compose] conversations | `composeConversations` server/conversation.js |
| P1 | [tool translate] community_view | `renderCommunity` public/render.js |
| P1 | [human modify] → loop | design form + "Regenerate community" (design revisions kept) |
| P2 | [human select] utterance | the "What if…" button on each utterance |
| P2 | [human specify] responder | What-if panel responder form |
| P2 | [tool compose] scenario_prompt | `composeScenarioPrompt` |
| P2 | [model generate]~ scenario_replies | `generateScenarioReplies` |
| P2 | [tool compose] whatif_conversation | `composeBranch` |
| P2 | [tool translate] whatif_view | `renderConversation` |
| P3 | [human select] troll_reply | the "Moderate" button on what-if replies |
| P3 | [human specify] moderator_comment | moderator textarea |
| P3 | [tool compose] moderation_prompt | `composeModerationPrompt` |
| P3 | [model generate]~ troll_responses | `generateTrollResponses` |
| P3 | [tool compose] moderated_conversation | `composeBranch` |
| P3 | [tool translate] moderated_view | `renderConversation` |
| P4 | [tool select] sampled_personas | `samplePersonas` |
| P4 | [tool compose]/[model generate]~ ×2 | the same post/reply functions, run on the sampled personas |
| P4 | [tool compose] multiverse_conversations | `composeConversations` |
| P4 | [tool translate] community_views | community tabs |
| P4 | [human select] selected_community_view | clicking a tab |
| P5 | select / specify | the "Multiverse" button on an utterance, using the same responder form plus K |
| P5 | [tool compose] multiverse_prompt | `composeScenarioPrompt` (with a variation note) |
| P5 | [model generate]~ ×K | `generateScenarioReplies` called K times |
| P5 | [tool compose] alternative_conversations | `composeBranch` ×K |
| P5 | [tool translate] alternative_views | side-by-side columns |

## Open choices (defaults taken)
- Provider: the Claude CLI with the `haiku` model (env `CLAUDE_MODEL`), because it is fast and called many times.
- Persistence: browser localStorage.
- Layout: design form on the left; the forum in the centre with community tabs; a right drawer for What-if, moderation, and the multiverse.
- Temperature: the CLI has no temperature flag, so higher temperature is approximated with independent samples plus a per-sample variation seed in the prompt.
