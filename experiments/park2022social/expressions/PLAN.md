# PLAN — "System X" (community simulator)

The design has no goal, descriptions, representations, references or images, so everything below
is inferred from the identifiers. Reading: a designer describes an online community
(`community_design`), the model populates it with members (`personas`), posts and threaded
replies (`conversations`), rendered as a forum feed (`community_view`). The designer revises the
design and regenerates (loop), probes "what if" a given member replied somewhere (process 2),
tries a moderator intervention on a troublesome reply (process 3), re-runs the whole community
several times with differently sampled members (process 4, "multiverse"), and generates several
alternative continuations of one thread (process 5).

Defaults taken (no confirmation, per the experiment instructions):

| Open choice | Default |
| --- | --- |
| Stack | Node 20 + Express backend, vanilla JS single-page frontend (no build step), `node:test` tests |
| Model provider | local Claude Code CLI (`claude -p --output-format json --json-schema …`, `CLAUDECODE` removed), behind `callModel()` in `server/llm.js`; model `haiku` by default (`SIM_MODEL` env) |
| Long runs | background jobs with progress polling (`/api/jobs/:id`) |
| Persistence | one JSON file `data/store.json` (design versions, rounds, branches) |
| Layout | left: design editor + round history; centre: forum feed; right: tabs for What-if / Moderation / Alternatives / Multiverse |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| community_design | record | `{name, goal, rules[], seedMembers[], personaCount, postCount, repliesPerPost}`; versioned | `server/schema.js` (`validateCommunityDesign`), `public/app.js` design form |
| personas | language* | `{id, username, description}` — description is prose | `server/processes.js` |
| post_prompts / multiverse_post_prompts | language* | one prompt per posting persona | `server/prompts.js` |
| posts / multiverse_posts | language* | `{id, author, title, body}` | `server/processes.js` |
| reply_prompts / multiverse_reply_prompts | language* | one prompt per post | `server/prompts.js` |
| replies / multiverse_replies | language* | per post: `[{id, author, text, parent}]` | `server/processes.js` |
| conversations / conversation | graph(*) | tree `{id, nodes:[{id,parentId,author,text,title?,kind}]}` | `server/tools.js` |
| community_view / community_views / selected_community_view | visual(*) | rendered forum feed | `public/app.js` `translateToView` |
| utterance | selection | node id in a conversation (clicked in the feed) | `public/app.js` |
| responder | record | `{username, description, followUps}` | What-if form |
| scenario_prompt / moderation_prompt / multiverse_prompt | language | composed prompts | `server/prompts.js` |
| scenario_replies / troll_responses / multiverse_replies_2 | language* | new reply nodes | `server/processes.js` |
| whatif_conversation / moderated_conversation / alternative_conversations | graph(*) | branched trees, new nodes flagged | `server/tools.js` |
| troll_reply | selection | node id in the what-if conversation | `public/app.js` |
| moderator_comment | language | moderator text written by the human | Moderation form |
| multiverse_scenario | record | `{alternatives, direction, repliesPerAlternative}` | Alternatives form |
| sampled_personas | language* | random subset of personas per universe | `server/tools.js` `samplePersonas` |

## Transformations

| Process | Step | Code |
| --- | --- | --- |
| 1 | [model expand]~ design → personas | `expandPersonas` (`server/processes.js`) |
| 1 | [tool compose] post prompts | `composePostPrompts` (`server/prompts.js`) |
| 1 | [model generate]~ posts | `generatePosts` |
| 1 | [tool compose] reply prompts | `composeReplyPrompts` |
| 1 | [model generate]~ replies | `generateReplies` |
| 1 | [tool compose] conversations | `composeConversations` (`server/tools.js`) |
| 1 | [tool translate] community view | `translateToView` (`public/app.js`) |
| 1 | [human modify] → design (loop) | design editor "Save & regenerate"; rounds kept |
| 2 | [human select] conversation + utterance | click a post/reply, "What if…" |
| 2 | [human specify] responder | What-if form |
| 2 | [tool compose] scenario prompt | `composeScenarioPrompt` |
| 2 | [model generate]~ scenario replies | `generateScenarioReplies` |
| 2 | [tool compose] what-if conversation | `branchConversation` |
| 2 | [tool translate] what-if view | `translateToView` |
| 3 | [human select] troll reply | click a node in the what-if view |
| 3 | [human specify] moderator comment | Moderation form |
| 3 | [tool compose] moderation prompt | `composeModerationPrompt` |
| 3 | [model generate]~ troll responses | `generateTrollResponses` |
| 3 | [tool compose] moderated conversation | `branchConversation` |
| 3 | [tool translate] moderated view | `translateToView` |
| 4 | [tool select] sampled personas | `samplePersonas` |
| 4 | [tool compose] / [model generate]~ ×2 / [tool compose] | same functions as process 1, per universe |
| 4 | [tool translate] community views | `translateToView` per universe |
| 4 | [human select] selected view | click a universe card |
| 5 | [human select] conversation + utterance | click a node, "Alternatives…" |
| 5 | [human specify] multiverse scenario | Alternatives form |
| 5 | [tool compose] multiverse prompt | `composeMultiversePrompt` |
| 5 | [model generate]~ alternatives | `generateAlternatives` |
| 5 | [tool compose] alternative conversations | `branchConversation` per alternative |
| 5 | [tool translate] alternative views | `translateToView` side by side |
