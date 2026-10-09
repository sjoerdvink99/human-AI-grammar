# PLAN — System X

The design has 8 processes. It has no goal, description, representation descriptions, references, or images, so the meaning of every identifier below is inferred from its name and where it sits in the processes.

**Interpretation.** System X is an authoring and runtime tool for **multi-party conversations with embodied AI agents (avatars)**.
A designer places avatars and content in scenes and gives each agent a persona and the group a shared setup. Scenes are then chained into a flow of conversation "snippets", which compiles into a `conversation_design`.
The design can be run live, with spoken agent turns, human messages, wizard-style operator interventions, and rule-based autonomous interventions. It can also be test-run and reviewed, and finished runs can be analysed on a dashboard with model Q&A.

## Stack (repository was empty)
- **Backend:** Node 20 + Express (TypeScript via `tsx`). JSON-file persistence in `server/data/`.
- **Frontend:** React 18 + Vite + TypeScript, no UI library, hand-written CSS.
- **Model:** one function `callModel()` in `server/model.ts`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swap provider there.
- **Speech (tool_3):** the browser Web Speech API (`speechSynthesis`), one voice per agent.
- **Charts:** hand-written SVG bars.

## Representations
| id | type | contents | file |
|---|---|---|---|
| available_avatars | `Avatar[]` (visual*) | built-in SVG avatars (id, name, color, svg) | `src/assets.ts` |
| available_content | `ContentItem[]` (visual*) | built-in backgrounds + props (SVG) | `src/assets.ts` |
| selected_avatars / selected_content | `string[]` ids | library picks | `src/App state: design.selectedAvatarIds/ContentIds` |
| scene (scene_1→scene_2) | `Scene` {id,name,background,placements[{itemId,kind,x,y,scale}]} | spatial layout on a canvas | `src/components/SceneEditor.tsx` |
| agent_settings* | `AgentSettings` {avatarId,name,persona,role,style,voice} | one per avatar | `src/types.ts`, `SettingsPanel.tsx` |
| party_settings* | `PartySettings` {sceneId,topic,goal,turnTaking,maxTurns,humanRole} | one per scene | same |
| scenes* | `Scene[]` | all scenes | `DesignStudio.tsx` |
| snippet_flow | `{nodes: SnippetNode[], edges: {from,to,condition}[]}` | graph of snippets (one node per scene) | `FlowEditor.tsx` |
| snippet_settings* | `SnippetSettings` {nodeId,goal,maxTurns,endCondition,opening} | per node | `FlowEditor.tsx` |
| conversation_prompts* | `string[]` | per-snippet system prompts compiled by tool_1 | `server/compile.ts` |
| conversation_design | `ConversationDesign` record | everything above + prompts | `server/compile.ts`, `server/data/designs` |
| transcript | `Turn[]` {speaker,text,kind,snippetId,ts,meta} | live run | `server/runtime.ts` |
| turn_prompt / agent_message | string / string | | `runtime.ts` |
| speech | audio via speechSynthesis | | `src/speech.ts` |
| human_message | string | | `RunView.tsx` |
| intervention_intent | one of redirect, encourage, clarify, summarize, deepen, wrap_up | buttons | `RunView.tsx` |
| intervention_prompt / candidate_messages* (3) / chosen_message | | | `runtime.ts`, `RunView.tsx` |
| impromptu_context | {chosenMessage,intent,agentId,turnsLeft} | active steering context | `runtime.ts` |
| impromptu_prompt / impromptu_reply | | | `runtime.ts` |
| autonomy_rules | {enabled,silenceSec,dominanceRatio,offTopicKeywords,maxAgentStreak} | form | `RunView.tsx` |
| intervention_type | one of none, invite_human, balance, redirect, keep_going | rule engine output | `server/rules.ts` |
| autonomous_prompt / autonomous_message | | | `runtime.ts` |
| saved_runs* / selected_runs* | saved transcripts / checked subset | | `server/data/runs`, `AnalyticsView.tsx` |
| events* | {runId,type,speaker,ts,words} | extracted from transcripts | `server/analytics.ts` |
| metrics / review_metrics | record of counts, shares, latency, intervention counts | | `server/analytics.ts` |
| dashboard / review_dashboard | SVG charts | | `src/components/Dashboard.tsx` |
| analysis_question / analysis_answer | text | | `AnalyticsView.tsx`, `server/index.ts` |
| test_transcript | Turn[] from a non-interactive test run | | `runtime.ts` |

## Transformations
| P | step | code |
|---|---|---|
| 1 | human select avatars/content | `LibraryPanel` checkboxes on thumbnails |
| 1 | human compose → scene | `SceneEditor` drag selected items onto canvas |
| 1 | human specify agent/party settings | `SettingsPanel` forms |
| 1 | human modify scene_1→scene_2 | drag/scale/remove on canvas after settings exist |
| 1 | human compose scenes + flow | `FlowEditor`: add scenes as nodes, link nodes |
| 1 | human specify snippet settings | `FlowEditor` node form |
| 1 | tool_1 compose prompts | `compilePrompts()` in `server/compile.ts` |
| 1 | tool_1 compose design | `compileDesign()` → POST `/api/designs/compile` |
| 2 | tool_2 execute | `startRun()` |
| 2 | tool_2 compose turn prompt | `buildTurnPrompt()` |
| 2 | model generate | `callModel()` |
| 2 | tool_3 translate | `speak()` in `src/speech.ts` |
| 2 | tool_2 compose (append, loop) | `appendTurn()` + "Next turn"/Auto-play |
| 3 | human specify / tool_2 compose | message box → `appendTurn()` |
| 4 | intent → prompt → 3 candidates → pick → impromptu context → prompt → reply → append (loops while context active) | `proposeInterventions()`, `buildImpromptuContext()`, `buildImpromptuPrompt()` |
| 5 | rules → `selectInterventionType()` → `buildAutonomousPrompt()` → model → append; checked after every turn and on a timer for silence | `server/rules.ts`, `runtime.ts` |
| 6 | select runs → `extractEvents()` → `computeMetrics()` → `Dashboard` | `server/analytics.ts` |
| 7 | question → model answer | `/api/analysis/ask` |
| 8 | test run (N automatic agent turns) → metrics → dashboard → human edits design (back to Design Studio) | `/api/designs/:id/test`, `ReviewView.tsx` |

## Defaults chosen (no confirmation; experiment instructions)
- Model: Claude Code CLI, model `sonnet` by default (`CLAUDE_MODEL` env overrides).
- Persistence: JSON files.
- Layout: top tab bar with four tabs (Design, Run, Review, Analytics).
- Images: none in the design.
