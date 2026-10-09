# NOTES: decisions the design did not determine

`design.json` contains only the 8 process expressions. The name ("System X"), goal, description, process descriptions, representation descriptions, references and images are all empty.
Everything below was therefore inferred from identifier names and process structure.

## Overall interpretation
- **Domain.** The design is read as an authoring and runtime tool for **multi-party spoken conversations between avatar-embodied AI agents and a human participant**. The evidence:
  - avatars, scenes, agent and party settings, and a snippet flow;
  - a transcript, speech, human messages, interventions and autonomy;
  - runs and dashboards.
- **Application shape.** The processes map to four tabs of one app:
  - Design (process 1)
  - Run (processes 2, 3, 4 and 5 together, all on one live transcript)
  - Test & review (process 8)
  - Analytics (processes 6 and 7)
- **"Snippet".** A snippet is one segment of the conversation that takes place in one scene, with its own goal and turn budget. Snippets are the nodes of `snippet_flow`; links between them are transitions.

## Representations (contents chosen)
| id | chosen content |
|---|---|
| available_avatars | 8 built-in SVG cartoon characters, generated in code (`src/assets.ts`); no upload |
| available_content | 6 background scenes and 8 props, as SVG |
| scene | background + placements `{itemId, kind, x, y (0..1 fractions), scale}` + `version` counter; 16:9 stage |
| agent_settings | name, role, persona, speaking style, browser voice, rate, pitch; one per selected avatar, shared across scenes |
| party_settings | one per scene: topic, group goal, human's role, turn-taking policy (`mention_first` or `round_robin`) |
| snippet_flow | nodes (snippet → scene) + edges with an optional keyword condition + a start node |
| snippet_settings | title, goal, opening, "ends when" text, turn budget |
| conversation_prompts | one plain-text block per snippet, combining setting, topic, goals, participants and opening |
| conversation_design | JSON record: compiled snippets (prompt, agent ids, turn budget, transitions, turn-taking), agents, start node, human name, version, and the source draft (so it can be reopened in the studio) |
| transcript | list of turns `{speaker, text, kind (agent/human/impromptu/autonomous/system), snippetId, timestamp, meta}` |
| intervention_intent | fixed set: redirect, encourage_human, clarify, deepen, summarize, wrap_up |
| candidate_messages | exactly 3 candidate lines for a chosen speaker (structured JSON output) |
| impromptu_context | `{intent, chosenMessage, agentId, turnsLeft}`; the human chooses 1–5 turns |
| autonomy_rules | enabled, silence seconds, dominance share + window, topic keywords, wrap-up-after N turns, cooldown |
| intervention_type | none / invite_human / balance / redirect / wrap_up |
| saved_runs | every run (live and test) is auto-saved as a JSON file in `server/data/runs` |
| events | one per non-system turn: type, speaker, word count, gap since the previous turn, snippet |
| metrics | turns, words, words/turn, human word share, agent balance (1 − normalised Gini of agent turn counts), mean gap, duration, per-speaker / per-kind / per-snippet counts, per-run table |
| dashboard | metric tiles + horizontal bar charts written in plain SVG/CSS; event table on demand |
| test_transcript | a run in `test` mode: agents only, no human, capped at 12 turns (`MAX_TEST_TURNS`) |

## Transformations (behaviour chosen)
- **Process 1, `scene_1 → scene_2`.** Every move, resize or removal increments `scene.version`, which is shown as "v2" on the scene tab. Old versions are not kept, because no later step compares them.
- **Process 1, tool_1 compose.** Done deterministically on the server. A live preview of `conversation_prompts` is shown under the editor.
- **Process 1, compiling.** Compilation validates the draft and refuses to compile if:
  - there are no snippets or no start node;
  - a scene has no agent;
  - a scene has no topic;
  - a turn budget is below 1.
- **Turn-taking.**
  - A snippet opens with its facilitator. "Facilitator" means a role matching facilitator, host, moderator or lead; otherwise the first agent opens.
  - With `mention_first`, an agent whose name appears in the last message replies next.
  - Otherwise turns go round robin.
  - Picking the next speaker with a model would add a step that is not in the design, so it is done in code.
- **Snippet transitions.**
  - If the latest turn contains an edge's keyword, the flow follows that edge at once.
  - When the turn budget is used up, the flow follows the edge without a condition, or else the first edge.
  - If there is no outgoing edge, the run ends.
- **Process 2 loop.**
  - The operator presses "Next turn" for each turn.
  - Alternatively, Auto-play runs turns with a 0.7 s gap. It waits until speech has finished. By default it pauses when an agent addresses the human by name.
- **Process 2, tool_3 translate.** Speech is generated in the browser with `speechSynthesis`, using a voice, rate and pitch set per agent. There is no server-side audio.
- **Process 4.**
  - The operator picks an intent and a speaker (default: the next speaker) and generates 3 candidates. Candidates can be regenerated.
  - The selected candidate becomes the impromptu context. The chosen agent replies at once using the impromptu prompt.
  - The context stays active for the next N turns of that agent; this is the loop back to `impromptu_context`. It shows as a banner with a "clear" button and is cleared when the snippet changes.
  - The model is asked to adapt the chosen line, not repeat it word for word. The candidate is not inserted verbatim.
- **Process 5.**
  - The rule engine is deterministic. It checks wrap-up first, then silence, then dominance, then topic drift, and respects the cooldown.
  - It runs after every turn and every 5 s, so that the silence rule can fire. A balance intervention is spoken by the quietest agent; all other types by the facilitator.
- **Process 7.** The prompt contains the metrics JSON and the transcripts of the selected runs, about 40k characters in total, keeping the most recent part of each.
- **Process 8.**
  - The test runs in the background, and the UI polls every 2 s.
  - "Modify design" edits the compiled snippet prompts, turn budgets and agent roles and personas directly, and each save creates a new version.
  - "Open in Design studio" gives structural edits instead. Earlier test runs are listed with the design version they used, for comparison.
- **Validation of generative output.** `cleanMessage()` does the following:
  - strips name prefixes, surrounding quotes and `*stage directions*`;
  - collapses whitespace;
  - caps messages at 600 characters;
  - rejects empty output.
- **Busy handling.** Only one model call per run at a time. A second request gets HTTP 409, and the client serialises its own calls.

## Model prompts
- **Agent turn.** The system prompt holds the agent's identity, role, persona and style, plus the snippet's conversation prompt. The rules: reply with only the spoken words, 1–3 short sentences, no prefixes, stage directions or emojis. The user prompt holds the last 24 turns, turn-budget progress and "Now say your next line as X".
- **Candidates.** An operator-assistant system prompt, the snippet prompt, the transcript, the intent text and the speaker persona, asking for exactly 3 different lines. Validated with `--json-schema`.
- **Impromptu reply and autonomous message.** Same as an agent turn, plus a DIRECTION section: the operator's intent and chosen line, or the rule type's instruction.
- **Analysis.** An analyst system prompt: answer only from the transcripts and metrics given, cite run ids, speakers and quotes, stay under 250 words.

## Libraries and infrastructure
- **Libraries.** Node 20, Express 4, React 18, Vite 5, TypeScript, tsx and concurrently. No UI or chart library and no database.
- **Model.** `callModel()` in `server/model.ts` spawns `claude -p --output-format json --model sonnet --tools "" --no-session-persistence --system-prompt … [--json-schema …]`. It runs with `CLAUDECODE` deleted from the environment and `cwd` set to the OS temp directory. `MOCK_MODEL=1` swaps in a deterministic stub for tests.
- **Persistence.**
  - Compiled designs and runs are JSON files on the server.
  - The draft, current tab, design and run are kept in `localStorage`.
  - URL shortcuts `?example`, `?tab=`, `?design=` and `?run=` exist for demos.

## Layout and styling
- **Global layout.** A dark top bar with four numbered tabs, and light cards on a grey background.
- **Design tab.**
  - Top row: three columns (library, scene canvas, party and agent settings).
  - Below: a full-width flow editor (SVG nodes you can drag, linked with arrows, with a side form).
  - Below that: the compiled-prompt preview.
- **Run tab.**
  - Left: the scene stage with a speech bubble over the last speaker, a glow on the avatar while it speaks, the snippet bar, a chat-style transcript and the human input.
  - Right: control cards for the conversation, operator intervention and autonomy rules.
- **Turn styling.** Impromptu turns have an orange left border and an "operator: intent" tag. Autonomous turns have a purple border and an "auto: type" tag.
- **Example design.** A "Load example" design (a car-free town-centre debate: café → park, 3 agents) lets you try the runtime right away.

## Did the design remind me of a specific published system?
Not with confidence. The combination reads like a research tool for authoring and orchestrating multi-party conversations with embodied conversational agents, for example for social-skills training, role-play or group-discussion studies. It has:
- avatar and scene authoring;
- a flow of conversation "snippets";
- a live runtime with human participation;
- Wizard-of-Oz-style operator interventions with model-proposed candidates;
- rule-based autonomy;
- run analytics.

I could not place it as one specific paper, and I did not look anything up.

Some choices came from general background knowledge rather than from the design:
- **Persona fields** (name, role, persona, speaking style) follow the common "generative agents / character persona" pattern, as in Park et al.'s *Generative Agents*.
- **Model-suggested lines in process 4.** Treating it as a Wizard-of-Oz operator console, where the model suggests lines and the operator picks one, comes from general HCI Wizard-of-Oz practice.
- **Agent-only test runs in process 8.** Treating a "test run" as agents talking without a human comes from simulation-based testing of dialogue systems.
- **Rule types in process 5** (silence → invite the human, dominance → balance, topic drift → redirect, wrap-up) come from facilitation and group-moderation literature.
- **Dashboard metrics** (speaking share, turn balance, gaps) are standard conversation-analytics measures from group-discussion research.
