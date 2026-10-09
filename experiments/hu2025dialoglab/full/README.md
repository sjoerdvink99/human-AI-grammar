# System X — conversation design toolkit

![Screenshot of the rebuilt app](screenshot.webp)

A visual toolkit for designing, simulating, and verifying multi-party conversations between humans and AI agents, built from `design.json`.

## Run

Requirements: Node 20+, and the Claude Code CLI (`claude`) installed and logged in.

```bash
npm install
npm run dev          # API on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm run build && npm start   # serves the built app from the API on :8787
npm test             # unit tests (fake model)
npx tsx scripts/smoke.ts     # end-to-end against a running API and the real CLI
```

Environment: `CLAUDE_MODEL` (default `haiku`, used for every turn), `CLAUDE_ANALYSIS_MODEL` (for analytics answers; defaults to `CLAUDE_MODEL`), `CLAUDE_BIN`, `PORT`, `DATA_DIR`.

All model calls go through `callModel()` in `server/model.ts`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. To use a different provider, replace that one function.

## Tabs

1. **Author**: select avatars and content, place them on scene stages, set personas, parties and turn-taking, connect snippets in the flow graph, and read the composed prompts. **Compile & save** creates the `conversation_design`.
2. **Simulate**: preview the saved design in one of four modes: AI only, *I play the human*, *Simulated human · I steer*, or *Simulated human · autonomous*. The run is saved when it finishes or you stop it.
3. **Verify**: select saved runs to see the events, the metrics dashboard and a comparison table, and ask questions about the runs in natural language.
4. **Revise & retest**: run the design headlessly, compare rounds, and go back to **Revise design**.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 Author | `[human select]` avatars/content | `src/authoring/LibraryPicker.tsx` |
| 1 | `[human compose]` → `scene` | `SceneEditor` / `SceneStage` drag & drop, `src/authoring/SceneEditor.tsx` |
| 1 | `[human specify]` → `agent_settings`, `party_settings` | `ParticipantPanel`, `PartyPanel`, `src/authoring/SettingsPanels.tsx` |
| 1 | `[human modify]` `scene_1 → scene_2` | `SceneStage` drag/remove; settings forms |
| 1 | `[human compose]` → `scenes`, `snippet_flow` | `src/authoring/SnippetFlowEditor.tsx` (+ scene tabs) |
| 1 | `[human specify]` → `snippet_settings` | snippet form in `SnippetFlowEditor.tsx` |
| 1 | `[tool_1 compose]` → `conversation_prompts` | `composeConversationPrompts()`, `src/authoring/compose.ts` |
| 1 | `[tool_1 compose]` → `conversation_design` | `composeConversationDesign()` + `PUT /api/designs/:id` |
| 2 Simulate | `[tool_2 execute]` | `Orchestrator.start/loop/scheduleNextSpeaker`, `src/simulation/orchestrator.ts` |
| 2 | `[tool_2 compose]` → `turn_prompt` | `composeTurnPrompt()`, `src/simulation/prompts.ts` |
| 2 | `[model generate]~` → `agent_message` | `POST /api/model/agent_message`, `server/operations.ts` |
| 2 | `[tool_3 translate]` → `speech` | `makeSpeaker()`, `src/simulation/speech.ts` (Web Speech API) |
| 2 | `[tool_2 compose]` → `transcript` | `Orchestrator.speakAndAppend()` |
| 3 Real human | `[human specify]` → `human_message` | human input panel in `SimulationView.tsx` |
| 3 | `[tool_2 compose]` | `Orchestrator.submitHumanMessage()` |
| 4 Controlled | `[human specify]` → `intervention_intent` | intent chips in `SimulationView.tsx` |
| 4 | `[tool_2 compose]` → `intervention_prompt` | `composeInterventionPrompt()` |
| 4 | `[model generate]~` → `candidate_messages` | `POST /api/model/candidate_messages` (JSON, validated by `parseCandidates`) |
| 4 | `[human select]` → `chosen_message` | candidate cards → **Approve** |
| 4 | `[tool_2 compose]` → `impromptu_context` | `Orchestrator.approveCandidate()` |
| 4 | `[tool_2 compose]` → `impromptu_prompt` | `composeImpromptuPrompt()` |
| 4 | `[model generate]~` → `impromptu_reply` | `POST /api/model/impromptu_reply` |
| 4 | `[tool_2 compose]` (loop) | `Orchestrator.impromptuTurn()` |
| 5 Autonomous | `[human specify]` → `autonomy_rules` | `AutonomyPanel` in `SimulationView.tsx` |
| 5 | `[tool_2 select]` → `intervention_type` | `Orchestrator.pickAutonomousIntervention()` |
| 5 | `[tool_2 compose]` → `autonomous_prompt` | `composeAutonomousPrompt()` |
| 5 | `[model generate]~` → `autonomous_message` | `POST /api/model/autonomous_message` |
| 5 | `[tool_2 compose]` (loop) | `Orchestrator.autonomousTurn()` |
| 6 Verify | `[human select]` → `selected_runs` | run checklist in `src/analytics/VerifyView.tsx` |
| 6 | `[tool_4 extract]` → `events` | `extractEvents()`, `src/analytics/analyze.ts` |
| 6 | `[tool_4 evaluate]` → `metrics` | `computeMetrics()` |
| 6 | `[tool_4 translate]` → `dashboard` | `Dashboard`, `ComparisonTable`, `src/analytics/Dashboard.tsx` |
| 7 Query | `[human specify]` → `analysis_question` | `AskPanel` in `VerifyView.tsx` |
| 7 | `[model generate]~` → `analysis_answer` | `composeAnalysisPrompt()` + `POST /api/model/analysis_answer` |
| 8 Retest | `[tool_2 execute]` → `test_transcript` | headless `Orchestrator` in `src/analytics/RetestView.tsx` |
| 8 | `[tool_4 evaluate]` → `review_metrics` | `analyzeRun()` |
| 8 | `[tool_4 translate]` → `review_dashboard` | `Dashboard` + rounds `ComparisonTable` |
| 8 | `[human modify]` (loop) | **Revise design** → Author tab → Compile & save (version + 1) |
