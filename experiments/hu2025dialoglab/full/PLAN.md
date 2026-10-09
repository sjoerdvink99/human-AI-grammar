# PLAN — System X (multi-party conversation design toolkit)

Design: `design.json` (8 processes, no references, no images).

## Stack (default taken, repo was empty)
- Frontend: Vite + React + TypeScript (no UI library; hand-written CSS and SVG).
- Backend: Express (TypeScript, run with `tsx`). Persists designs and saved runs as JSON files in `data/`.
- Model provider: the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env), behind one function `callModel()` in `server/model.ts`.
- Speech synthesis (tool_3): browser Web Speech API (`speechSynthesis`) — no API keys available.
- Tests: Vitest.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| available_avatars | `Avatar[]` | built-in SVG avatar library | `src/library.ts` |
| available_content | `ContentItem[]` | built-in SVG slides/images (+ uploads) | `src/library.ts` |
| selected_avatars / selected_content | `string[]` ids | picked items, shown as a tray | `src/authoring/LibraryPicker.tsx` |
| scene / scenes | `Scene` / `Scene[]` | placements `{refId,x,y}` of participants and content on a 2D stage | `src/types.ts`, `src/authoring/SceneEditor.tsx` |
| agent_settings | `Participant[]` | name, kind (ai/human), persona, behaviour (verbosity, assertiveness), voice | `src/authoring/ParticipantPanel.tsx` |
| party_settings | `Party[]` | member ids + turn-taking rule (round-robin / random / moderator / addressed) | `src/authoring/PartyPanel.tsx` |
| snippet_flow | `SnippetFlow` | nodes (snippet→scene) and directed edges | `src/authoring/SnippetFlowEditor.tsx` |
| snippet_settings | `SnippetSettings` per node | topic, turns, style, goal | same |
| conversation_prompts | `ConversationPrompt[]` | per-snippet composed prompt text | `src/authoring/compose.ts` |
| conversation_design | `ConversationDesign` | everything above, compiled + saved | `src/authoring/compose.ts`, `server/store.ts` |
| transcript / test_transcript | `TranscriptEntry[]` | speaker, text, kind, time, duration | `src/types.ts` |
| turn_prompt, intervention_prompt, impromptu_prompt, autonomous_prompt | `string` | composed by orchestrator | `src/simulation/prompts.ts` |
| agent_message, impromptu_reply, autonomous_message, human_message | `string` → transcript entry | | `src/simulation/orchestrator.ts` |
| speech | `SpeechResult` | spoken utterance + measured duration | `src/simulation/speech.ts` |
| intervention_intent / intervention_type | `InterventionIntent` enum | topic_shift, question, agree, disagree, joke, summarize | `src/types.ts` |
| candidate_messages / chosen_message | `string[]` / `string` | | `src/simulation/InterventionPanel.tsx` |
| impromptu_context | `ImpromptuContext` | trigger message, intent, remaining turns | `src/simulation/orchestrator.ts` |
| autonomy_rules | `AutonomyRules` | mode fixed/random, every N turns / probability, allowed types | `src/simulation/AutonomyPanel.tsx` |
| saved_runs / selected_runs | `SavedRun[]` / ids | recorded transcripts | `server/store.ts`, `src/analytics/VerifyView.tsx` |
| events | `ConvEvent[]` | question, topic_shift, interjection, long_turn, overlap | `src/analytics/analyze.ts` |
| metrics / review_metrics | `RunMetrics` | participation balance (Gini/entropy), speaking time, sentiment, coherence | `src/analytics/analyze.ts` |
| dashboard / review_dashboard | React view | bars, timeline, sentiment line, transcript | `src/analytics/Dashboard.tsx` |
| analysis_question / analysis_answer | `string` | | `src/analytics/AskPanel.tsx` |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | human select | `LibraryPicker` (click avatars/content) |
| 1 | human compose | `SceneEditor` drag onto stage |
| 1 | human specify | `ParticipantPanel`, `PartyPanel` forms |
| 1 | human modify | `SceneEditor` (move/remove), forms |
| 1 | human compose | `SnippetFlowEditor` (add scenes, nodes, links) |
| 1 | human specify | snippet settings form |
| 1 | tool_1 compose | `composeConversationPrompts()` (auto, live) |
| 1 | tool_1 compose | `composeConversationDesign()` → Save |
| 2 | tool_2 execute | `Orchestrator.start()` / `scheduleNextSpeaker()` |
| 2 | tool_2 compose | `composeTurnPrompt()` |
| 2 | model generate~ | `POST /api/model/agent_message` |
| 2 | tool_3 translate | `speak()` |
| 2 | tool_2 compose | `appendToTranscript()`, loop |
| 3 | human specify | human input box when real human's turn approaches |
| 3 | tool_2 compose | `submitHumanMessage()` |
| 4 | human specify | intent buttons |
| 4 | tool_2 compose | `composeInterventionPrompt()` |
| 4 | model generate~ | `POST /api/model/candidate_messages` |
| 4 | human select | candidate cards → Approve |
| 4 | tool_2 compose | `startImpromptu()` |
| 4 | tool_2 compose | `composeImpromptuPrompt()` |
| 4 | model generate~ | `POST /api/model/impromptu_reply` |
| 4 | tool_2 compose | append + decrement, loop |
| 5 | human specify | `AutonomyPanel` |
| 5 | tool_2 select | `pickAutonomousIntervention()` |
| 5 | tool_2 compose | `composeAutonomousPrompt()` |
| 5 | model generate~ | `POST /api/model/autonomous_message` |
| 5 | tool_2 compose | append, loop |
| 6 | human select | run checklist in Verify |
| 6 | tool_4 extract | `extractEvents()` |
| 6 | tool_4 evaluate | `computeMetrics()` |
| 6 | tool_4 translate | `Dashboard` |
| 7 | human specify | `AskPanel` |
| 7 | model generate~ | `POST /api/model/analysis_answer` |
| 8 | tool_2 execute | headless `runHeadless()` in Retest tab |
| 8 | tool_4 evaluate / translate | `computeMetrics()` + `Dashboard` |
| 8 | human modify | "Revise design" → Author tab, loop with retest history kept |

## Open choices (defaults taken)
- Persistence: JSON files on disk. Layout: tabbed app (Author / Simulate / Verify / Retest).
- Model: Claude CLI, model alias from `CLAUDE_MODEL` (default `haiku` for turn latency).
- Speech: Web Speech API; falls back to word-count timing if unavailable/muted.
- Simulation modes in one Simulate view: human participant = none / real (I play) / simulated-controlled / simulated-autonomous.
