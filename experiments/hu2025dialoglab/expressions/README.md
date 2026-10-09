# System X: multi-party conversation studio

![Screenshot of the rebuilt app](screenshot.webp)

System X is a web app built from `design.json`, a design written in the Human-AI grammar. It lets you do four things:
- author conversations between several avatar-embodied AI agents and a human
- run them live, with speech, operator interventions and rule-based autonomous interventions
- test-run and revise them
- analyse saved runs

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm start          # builds the UI and serves everything on http://localhost:3001
npm test           # walks every process with a mock model
npm run typecheck
```

Model calls go through the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the environment).
- Set `CLAUDE_MODEL` to choose the model (default `sonnet`).
- Set `MOCK_MODEL=1` to run without the CLI.
- To change provider, replace `callModel()` in `server/model.ts`.

Speech uses the browser's Web Speech API.

Quick start: open the **Design** tab, click **Load example**, then **Compile conversation design**. Next, open the **Run** tab and press **Start new run**.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 | `[human select]` avatars and content | `src/components/LibraryPanel.tsx` |
| 1 | `[human compose]` → `scene_1` | `src/components/DesignStudio.tsx` (`placeItem`), `SceneView.tsx` (drag and drop) |
| 1 | `[human specify]` agent_settings*, party_settings* | `src/components/SettingsPanel.tsx` |
| 1 | `[human modify]` scene_1 → scene_2 | `SceneView.tsx` drag, resize and remove; `Scene.version` increments |
| 1 | `[human compose]` scenes* + snippet_flow | `src/components/FlowEditor.tsx` |
| 1 | `[human specify]` snippet_settings* | `FlowEditor.tsx` side form |
| 1 | `[tool_1 compose]` → conversation_prompts* | `composeConversationPrompts()` in `server/compile.ts` (live preview at `POST /api/designs/preview`) |
| 1 | `[tool_1 compose]` → conversation_design | `composeConversationDesign()` in `server/compile.ts` (`POST /api/designs/compile`) |
| 2 | `[tool_2 execute]` → transcript | `startRun()` in `server/runtime.ts` |
| 2 | `[tool_2 compose]` → turn_prompt | `composeTurnPrompt()` |
| 2 | `[model generate]~` → agent_message | `generateAgentTurn()` → `callModel()`; output is checked by `cleanMessage()` |
| 2 | `[tool_3 translate]` → speech | `speak()` in `src/speech.ts` |
| 2 | `[tool_2 compose]` → transcript (loop) | `composeIntoTranscript()`; "Next turn" or Auto-play in `RunView.tsx` |
| 3 | `[human specify]` human_message, `[tool_2 compose]` | message box in `RunView.tsx` → `POST /api/runs/:id/human` |
| 4 | `[human specify]` intervention_intent | intent buttons in `RunView.tsx` |
| 4 | `[tool_2 compose]` intervention_prompt, `[model generate]~` candidate_messages* | `composeInterventionPrompt()`, `generateCandidateMessages()` |
| 4 | `[human select]` chosen_message | candidate radio list in `RunView.tsx` |
| 4 | `[tool_2 compose]` impromptu_context, impromptu_prompt | `composeImpromptuContext()`, `composeImpromptuPrompt()` |
| 4 | `[model generate]~` impromptu_reply, `[tool_2 compose]` (loop while the context is active) | `generateAgentTurn()` with `run.impromptu` |
| 5 | `[human specify]` autonomy_rules | Autonomy panel in `RunView.tsx` → `PUT /api/runs/:id/autonomy` |
| 5 | `[tool_2 select]` intervention_type | `selectInterventionType()` in `server/rules.ts` |
| 5 | `[tool_2 compose]` autonomous_prompt, `[model generate]~`, `[tool_2 compose]` | `composeAutonomousPrompt()`, `runAutonomousTick()`; runs after every turn and every 5 s |
| 6 | `[human select]` selected_runs* | run list in `src/components/AnalyticsView.tsx` |
| 6 | `[tool_4 extract]` events*, `[tool_4 evaluate]` metrics | `extractEvents()`, `computeMetrics()` in `server/analytics.ts` |
| 6 | `[tool_4 translate]` dashboard | `src/components/Dashboard.tsx` |
| 7 | `[human specify]` analysis_question, `[model generate]~` analysis_answer | `AnalyticsView.tsx` → `answerAnalysisQuestion()` |
| 8 | `[tool_2 execute]` test_transcript | `executeTestRun()` (`POST /api/designs/:id/test`) |
| 8 | `[tool_4 evaluate]` review_metrics, `[tool_4 translate]` review_dashboard | `GET /api/runs/:id/review`, `Dashboard.tsx` in `ReviewView.tsx` |
| 8 | `[human modify]` conversation_design (loop) | "Modify design" form in `ReviewView.tsx` → `PUT /api/designs/:id` |

Types named after each representation are in `shared/types.ts`. See `PLAN.md` for the plan and `NOTES.md` for the decisions the design left open.
