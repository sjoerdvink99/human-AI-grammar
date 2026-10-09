# System X — collaborative two-character visual storytelling

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`. You and an AI build a short story together by moving two character symbols on a stage and writing sentences, in either order. A shared **action representation** (a weight vector over 13 actions, defined in `shared/actions.ts`) is what lets the app translate motion into language and language into motion.

## Run

Requirements: Node 20+ and the Claude Code CLI (`claude`) installed and logged in. No API key is needed.

```bash
npm install
npm run dev          # API on :8787 + Vite on :5173 → open http://localhost:5173
npm test             # unit tests for tools and output validators
npm run typecheck
npm run build && npm start   # production build served by the API server on :8787
node scripts/walkthrough.mjs /tmp/shots   # end-to-end walkthrough of all 11 processes (needs `npm run dev`)
```

Environment: `CLAUDE_MODEL` (default `haiku`), `CLAUDE_BIN` (default `claude`), `PORT` (default 8787).

Every model step goes through `callModel()` in `server/model.ts`. It runs `claude -p --output-format json --tools "" --system-prompt …` with `CLAUDECODE` removed from the environment, inside an empty temp directory. To switch providers, replace `claudeCliProvider` or call `setProvider()`.

## Using it

1. **Setting**: name and describe the two characters and the scene. *✨ Fill in with AI* (process 1) proposes text you can accept or discard. *🎨 Generate portraits* (process 2) paints an SVG portrait for each character; the portraits appear on the symbols.
2. **Playground → Record**: drag a character. When you let go, the take panel lets you *Also move* the other character (it replays the first one while you drag) or *Complete with AI* (process 3). The segment goes on the timeline and the AI narrates it (process 4).
3. **Next sentence**: type a direction and click *✍ Write* (process 5), or type a sentence and click *🎬 Animate this sentence*. The AI picks the action and animates both characters (process 6); you can preview it, *Regenerate motion*, or *🖐 Act it out myself* (process 7).
4. **Timeline**: edit any sentence in place (process 8). *✕ Delete sentence* then *↻ Regenerate sentence* gets a new one (process 10).
5. **Revise motion**: click a segment or scrub to a frame, then drag a character to overwrite its motion from that frame on (process 9).
6. **▶ Play story**: replays the motion with each sentence shown as a caption (process 11).

## Design → code map

| process | transformation | implementation |
| --- | --- | --- |
| 1 | `[model_6 expand]~` setting_1 → setting_2 | `expandSetting` in `server/prompts.ts`, `POST /api/setting/expand`; review UI in `src/components/SettingPage.tsx` |
| 2 | `[model_7 generate]~` → portraits_1* | `generatePortrait` + `sanitizeSvg` in `server/prompts.ts`, `POST /api/portraits` |
| 3 | `[human generate]` → user_motion_1 | dragging on `src/components/Stage.tsx`, recorded by `useRecorder` in `src/recorder.ts` |
| 3, 4, 10 | `[model_1 extract]` → action_embedding | `extractAction` in `server/prompts.ts`, `POST /api/motion/extract` |
| 3, 4, 10 | `[model_2 assign]` → active_character | `assignActiveFromMotion`, `POST /api/motion/active` |
| 3, 6, 7 | `[model_3 generate]` → proactive_motion | `generateProactive`, `POST /api/motion/proactive` |
| 3, 6, 7 | `[model_4 generate]` → reactive_motion | `generateReactive`, `POST /api/motion/reactive` |
| 3, 6, 7 | `[tool compose]` → scene_motion / generated_motion / combined_motion | `composeMotion` in `shared/tools.ts` (called from `completeMotion` in `src/pipelines.ts`) |
| 3 | process orchestration | `directManipulation` in `src/pipelines.ts`; `completeTake` in `src/App.tsx` |
| 4, 10 | `[tool translate]` → soft_prompt | `toSoftPrompt` in `shared/tools.ts` |
| 4, 10 | `[tool compose]` → narration_prompt | `composeNarrationPrompt` in `shared/tools.ts` |
| 4, 10 | `[model_6 generate]~` → motion_sentence / regenerated_sentence | `narrate` in `server/prompts.ts`, `POST /api/narrate`; orchestrated by `narrateMotion` in `src/pipelines.ts` |
| 5 | `[tool compose]` → sentence_prompt | `composeSentencePrompt` in `shared/tools.ts` |
| 5 | `[model_6 generate]~` → story_sentence | `generateSentence`, `POST /api/sentence/generate`; `sentenceFirst` in `src/pipelines.ts` |
| 6 | `[model_5 translate]` → sentence_embedding | `embedSentence`, `POST /api/sentence/embed` |
| 6 | `[tool match]` → nearest_actions* | `matchActions` in `shared/actions.ts` |
| 6 | `[tool compose]` → action_embedding_2 | `blendActions` in `shared/actions.ts` |
| 6 | `[model_6 assign]` → active_character_2 | `assignActiveFromSentence`, `POST /api/sentence/active` |
| 6 | orchestration | `analyzeSentence` + `motionFromText` in `src/pipelines.ts` |
| 7 | `[human generate]` → user_motion_2, then model_3 / model_4 / compose | `textGuidedManual` in `src/pipelines.ts` |
| 8 | `[human modify]` motion_sentence_1 → _2 | `SentenceBox` in `src/components/Timeline.tsx`, `editSentence` in `src/App.tsx` |
| 9 | `[human modify]` scene_motion_1 → _2 | Revise mode: `onRecorded` (revise branch) in `src/App.tsx` + `overwriteTrack` in `shared/tools.ts` |
| 10 | `[human modify]` delete sentence | `deleteSentence` in `src/App.tsx`; regenerate button in `Timeline.tsx` → `narrateSegment` |
| 11 | `[tool execute]` → playback_1 | playback interval in `src/App.tsx`, `frameAt` in `shared/tools.ts` |

Model prompts are in `server/prompts.ts` (one per operation). Shared types named after the design identifiers are in `shared/types.ts`.
