# NOTES: decisions the design did not determine

The design had no references and no images. Everything below is my choice.

## Stack and libraries
- Vite, React 18 and TypeScript for the frontend. Express with `tsx` for the backend. No UI, chart or state library: the CSS and SVG charts are written by hand, and state is React `useState` plus a framework-free `Orchestrator` class that the views subscribe to.
- Persistence: JSON files in `data/` (`designs.json`, `runs.json`). The working draft is also autosaved to `localStorage`.
- Tests: Vitest with a fake model. `scripts/smoke.ts` runs an end-to-end check against the real CLI.

## Model (the `model` actor)
- One provider function, `callModel()` in `server/model.ts`. It spawns `claude -p --output-format json --model <alias> --system-prompt … --tools "" --no-session-persistence`, sends the prompt on stdin, and removes `CLAUDECODE` from the environment.
- The default model is `haiku` to keep turn latency low (about 4 s per turn). It can be changed with `CLAUDE_MODEL` and `CLAUDE_ANALYSIS_MODEL`.
- There is one endpoint per model operation: `/api/model/{agent_message|candidate_messages|impromptu_reply|autonomous_message|analysis_answer}`. Each has its own system prompt, one automatic retry, and output validation:
  - Utterances are cleaned: name prefixes, quotes and `*stage directions*` are removed. If the model writes lines for other speakers, only the first speaker's line is kept. Output is capped at 700 characters and must not be empty.
  - Candidates must be JSON `{"candidates": [...]}`. If that fails, numbered or bulleted lines are accepted instead. Duplicates are removed, at most 5 are kept, and at least 1 is required.
- The orchestrator (tool_2) composes the prompts deterministically in `src/simulation/prompts.ts`. Each prompt uses the snippet's composed conversation prompt, the speaker's persona, the last 24 transcript turns, and rules for the phase (opening, wrapping up, impromptu reaction n of N). The analysis prompt includes each selected run's metrics as JSON and its transcript, capped at 160 lines.
- There is no streaming. Generation shows "X is thinking…" with a "…" bubble on the stage. Candidates can be regenerated or discarded.

## Speech (tool_3)
- No API keys are available, so speech uses the browser Web Speech API. Each participant gets a voice (automatic per participant, or chosen), plus pitch and rate. A Speech toggle is provided. When speech is off, timing is estimated at 400 ms per word.
- The measured spoken duration is stored as `durationMs` on each transcript entry and drives speaking-time metrics. The transcript clock is simulated: the end of the previous turn plus a 300 ms gap, which leaves out model latency.

## Authoring (process 1)
- Layout has three columns: the library on the left; the scene stage, flow editor and composed prompts in the middle; participants and parties on the right.
- Selecting an avatar creates a participant with default settings. Deselecting it removes the participant everywhere.
- A scene is a 16:9 stage. Items are placed by dragging them from a "selected, not yet placed" tray or by clicking them. Positions are stored as 0..1 coordinates. Scenes have tabs and can be added, duplicated and deleted.
- `agent_settings` fields: name, role (AI agent or human participant), persona, verbosity (brief/normal/elaborate), assertiveness, voice, pitch and rate.
- `party_settings` fields: name, members, and a turn-taking rule: round-robin, random weighted by assertiveness, moderator-led, or addressed-speaks-next. Each scene chooses which parties are active.
- `snippet_flow` is an SVG graph. Nodes can be dragged. Clicking a node's ● port and then another node adds a link, and clicking a link removes it. One node is marked as start. Execution order is a DFS from the start node, and unreachable nodes are dashed and skipped. Branches run one after another; there is no conditional branching.
- `snippet_settings` fields: topic, length in turns (1–40), style and goal.
- `conversation_prompts` are recomposed live and shown read-only. **Compile & save** creates a versioned `conversation_design`, and simulation always uses the last saved version.
- Validation: a design must have at least one scene and one snippet. Warnings cover unreachable snippets, scenes with no AI participants, and more than one human participant.
- Built-in library: 10 SVG avatars (8 people and 2 robots) and 5 content items (roadmap slide, sales chart, menu, map, poem). Each content item has a text description that is used in prompts. Image upload asks for such a description.
- An example design, "Product launch meeting", is preloaded.

## Simulation (processes 2–5)
- One Simulate view with a mode switch: AI only (P2), I play the human (P3), Simulated human · I steer (P4), and Simulated human · autonomous (P5). The design's process connections allow these to be combined. I made them exclusive per run, and "AI only" is always the base loop.
- Turn scheduling: parties take turns in rotation. Within a party, its rule picks the speaker. Participants who are in no party form an implicit round-robin party. No one speaks twice in a row.
- In AI-only and simulated modes, the human participant is not given scheduled turns and speaks only through interventions. In real-human mode they are scheduled like any other participant.
- P3: the upcoming speaker is computed one turn ahead, so the UI can show "Your turn is coming up next" before the turn. The creator can **Say** or **Pass**, and Enter submits.
- P4: there are six intents (topic shift, question, agree, disagree, light joke, summarize). The model drafts 3 candidates. While it does, the conversation pauses after the current turn. The approved message is inserted as the human participant's line and starts an impromptu phase of N AI reactions (default 3, configurable). The most assertive agent reacts first. The last reaction bridges back to the agenda, and then the scripted flow resumes. Impromptu turns do not count toward a snippet's length.
- P5: rules are fixed (every N scripted turns) or random (a probability per turn), with a set of allowed interjection types. The rules can be edited during a run. There is no impromptu phase after autonomous interjections, because the design's process 5 has none.
- If the design has no human participant, a generic "Guest" is used for interventions.
- Pause, resume and stop are available. The last composed prompt is shown in a collapsible panel for transparency. Runs are saved automatically on finish, stop or error, if anyone has spoken.

## Analytics (processes 6–8)
- Events (tool_4 extract):
  - question: the turn contains "?"
  - topic shift: an intent of `topic_shift`, or word overlap with the previous 3 turns below 0.06
  - interjection
  - long turn: more than 2× the median length and more than 40 words
  - short reply: 3 words or fewer
  - segment start
- Metrics (tool_4 evaluate):
  - speaking time, turns, words and share per speaker
  - participation balance: normalized entropy of speaking-time shares
  - sentiment: a small hand-built lexicon with negation, from −1 to 1
  - topic coherence: cosine bag-of-words similarity with the previous 3 turns, crudely stemmed and with stopwords removed
- Dashboard (tool_4 translate):
  - KPI tiles
  - a timeline with one lane per speaker, event glyphs and segment dividers; human and interjection turns are outlined and impromptu turns are dashed; clicking a turn jumps to it in the transcript
  - speaking-time bars
  - separate sentiment and coherence line charts with hover crosshairs (no dual axis)
  - a transcript with event badges
  - a comparison table when several runs are selected
- Colours use a fixed categorical palette assigned by the participant's order in the design.
- P7: free-text questions with example chips. The answer history is kept, and `**bold**` in answers is rendered.
- P8: the Retest tab runs the saved design headlessly (AI only, no speech), saves the run with mode `retest`, and shows its dashboard. A rounds table compares every retest of the design across versions. **Revise design** goes back to the Author tab, and saving there increments the version.

## Not verified
- I had no browser automation, so I did not click through the UI visually. TypeScript compiles, the Vite build succeeds, the unit tests (processes 1–7 logic) pass, the API persistence endpoints work, and a real-CLI smoke run of processes 2, 5, 6 and 7 succeeded.

## Did the design remind me of a published system?
Yes. The description (a visual toolkit for designing, simulating and verifying multi-party human–AI conversations, with scenes of avatars and shared content, parties, conversation snippets, a real-human versus simulated-human preview with human-controlled and autonomous intervention, and an analytics tool for verification) reads like a recent HCI research toolkit (CHI/UIST-style) for authoring group conversations with embodied LLM agents, possibly in VR or social XR. It did not remind me of one specific system I can name with confidence. I won't guess a title, and I did not look anything up.

Choices that came from that general knowledge rather than from the design:
- An avatar stage (2D) with a speaking glow and speech bubbles, which echoes embodied-avatar meeting tools. The design only says "spatial".
- Moderator-led and addressed-speaks-next turn-taking rules, which are common in multi-party dialogue research.
- Treating the "simulated human" as the human participant voiced by the LLM rather than as a separate agent type.
- Choosing participation balance as entropy, plus speaking time, sentiment and topic coherence, and showing events on a per-speaker timeline. The metric names come from the design. The entropy formulation and the timeline-lane layout are conventions I know from conversation-analytics work.

Everything else (the intent list, the impromptu-phase length, haiku as the default model, the JSON persistence, the tabs layout, and the example content) is my own choice.
