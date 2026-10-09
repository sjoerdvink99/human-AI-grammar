# System X — agent-assisted video editor

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar design). You upload footage. Each clip is sampled,
captioned and summarised, and the summaries are embedded for search. An editing agent then plans and runs
actions you approve one by one: overview, brainstorm, retrieval and storyboarding. You build the timeline from
the gallery, trim clips by describing what to keep, adjust trim bounds, remove clips, undo, and preview or
export the edit.

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) installed and logged in. No API key is needed.

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or: npm run build && npm start   (serves the built UI from :3001)
```

Checks: `npm run typecheck`, `npm test`, `npm run build`.

Environment (optional): `MODEL_1`, `MODEL_2`, `MODEL_3` (a `--model` value for each model role), `MODEL_TIMEOUT_MS`,
`CLAUDE_BIN`, `EMBED_MODEL` (Hugging Face model id, default `Xenova/all-MiniLM-L6-v2`), `DATA_DIR` (default `./data`), `PORT`.

All model calls go through `callModel()` in `server/model.ts`, which runs `claude -p --output-format json --json-schema …`
with `CLAUDECODE` removed from the environment. Embeddings go through `embed()` in `server/embed.ts`.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Ingest footage | tool_1 extract (frames) | `sampleFrames()` in `src/lib/frames.ts` (browser canvas) |
| | model_1 generate~ (frame captions) | `captionFrames()` in `server/processes/ingest.ts` |
| | model_2 generate~ (visual narrations) | `narrateVideo()` in `server/processes/ingest.ts` |
| | tool_1 assign (video ids) | `assignVideoId()` in `server/library.ts` |
| | tool_1 compose (gallery) | `composeGallery()` in `src/state/gallery.ts` |
| 2 Index | model_4 translate (embeddings) | `embed()` in `server/embed.ts` |
| | tool_2 compose (vector store) | `addToVectorStore()` in `server/processes/vectorStore.ts` |
| 3 Plan | human specify (editing command) | composer in `src/components/ChatPanel.tsx`, `onCommand` in `src/App.tsx` |
| | tool_1 compose (planning prompt) | `composePlanningPrompt()` in `server/prompts.ts` |
| | model_2 generate~ (goal + plan) | `generatePlan()` in `server/processes/agent.ts` |
| | human specify (plan revision) → loop | "Revise" form in `ChatPanel`, `onRevise` in `App.tsx` |
| 4 Execute | tool_1 extract (next action) | `extractNextAction()` in `src/App.tsx` |
| | human specify (approval) | Approve / Skip buttons in `ChatPanel` |
| | model_3 translate~ (function call) | `translateAction()` + `validateFunctionCall()` |
| | tool_1 execute | `executeFunctionCall()` in `server/processes/agent.ts` |
| | tool_1 modify (conversation) | `onApproval` / `applyResult` in `src/App.tsx` |
| 5 Overview | compose + model_2 generate~ | `composeOverviewPrompt()`, `generateOverview()` |
| 6 Brainstorm | compose + model_2 generate~ | `composeBrainstormingPrompt()`, `brainstormIdeas()` |
| 7 Retrieve | extract query, model_4 translate, tool_2 match | `retrieveVideos()`, `embed()`, `match()` |
| | tool_1 modify (gallery_2) | `applyRanking()` in `src/state/gallery.ts` |
| 8 Add to timeline | human select + tool_1 modify | gallery checkboxes, `addToTimeline()`, `markInTimeline()` |
| 9 Storyboard | extract, compose, model_2 generate~, extract | `storyboard()`, `composeStoryboardingPrompt()`, `validateStoryboardOrder()` |
| | tool_1 modify (timeline_3) | `applyStoryboardOrder()` in `src/state/timeline.ts` |
| 10 Manual edit | human modify | drag and drop in `TimelinePanel.tsx` → `moveClip()` |
| 11 Language trim | human select clip, extract frames, human specify command | `TimelinePanel` click → `TrimPanel.tsx` |
| | compose + model_2 extract~ + extract | `composeTrimmingPrompt()`, `trimClip()`, `validateTrim()` |
| | tool_1 modify (timeline_5) | `setTrim()` |
| 12 Adjust trim | human select bounds + modify | range sliders in `TrimPanel.tsx` → `setTrim()` |
| 13 Remove | human select + tool_1 modify | timeline checkboxes + "Remove selected" → `removeClips()` |
| 14 Undo | human specify + tool_1 modify | "Undo" → `undo()` (timeline version history) |
| 15 Preview | human specify + tool_3 execute | "Preview" → `PreviewPlayer.tsx` (sequential trimmed playback, WebM export) |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
