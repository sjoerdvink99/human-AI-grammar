# System X — visual ideation workbench

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (19 processes). Paste a text, brainstorm subject and tone keywords, expand them, combine them
with modifiers, styles or compositions, generate illustrations, and curate them on a moodboard.

## Run

Requires Node 20+ and a logged-in Claude Code CLI (`claude`) on the PATH. No API key is needed.

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
npm test           # unit tests for the deterministic tool steps
npm run typecheck
```

The style library (process 8) is built automatically the first time the app asks for it (about a minute) and cached
in `data/library.json`. Use "rebuild" in the Styles tab to rebuild it.

Model calls all go through `callModel()` in `server/llm.ts`, which runs `claude -p --output-format json --json-schema …`
with `CLAUDECODE` removed from the environment. Override models with `MODEL_1`, `MODEL_2`, `MODEL_3`, and the
number of parallel CLI calls with `MAX_PARALLEL`.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[model_1 generate]~` source r1 → subjects r2 + tones r3 | `generateKeywords` in `server/models.ts`; "Brainstorm keywords" in `src/components/Brainstorm.tsx` |
| 2 | `[human select]` subject r4; `[model_1 expand]~` → r5 | ⤷ button on Subjects; `expandKeyword(…, 'subject')` |
| 3 | `[human select]` tone r6; `[model_1 expand]~` → r7 | ⤷ button on Tones; `expandKeyword(…, 'tone')` |
| 4–7 | `[human select]` checked keywords r9/r12/r15/r18; `[tool_1 compose]` with modifiers r8 → prompts; `[model_3 generate]~` → images | checkboxes + "Generate images" per column; `composeWithModifiers` (`src/lib/compose.ts`); `generateImage` (`server/models.ts`) via `generateImages` in `src/store.ts` |
| 8 | `[tool_1 compose]` r21 → r22; `[model_1 generate]~` → r23; `[tool_1 compose]` → r24; `[model_2 translate]` → r25 | `buildLibrary`, `composeStyleInstructions`, `composeStyleRecords` (`server/styles.ts`); `describeStyles`, `embedTexts` (`server/models.ts`) |
| 9 | `[human specify]` query r26; `[model_2 translate]` → r27; `[tool_2 match]` → r28 | "Search styles by description" in `src/components/Styles.tsx`; `/api/embed`; `matchStyles` (`src/lib/match.ts`) |
| 10 | `[human select]` combo r30; `[model_2 translate]` → r31; `[tool_2 match]` → r32 | "Find styles that fit a keyword combination" → "Match styles" |
| 11 | `[human select]` matched styles r33; `[tool_1 compose]` → r34; `[model_3 generate]~` → r35 | checkboxes under the match results; `composeWithStyles` |
| 12 | `[human select]` combo r36 + searched styles r37; compose → r38; generate → r39 | "Apply checked styles to a keyword combination" |
| 13 | `[human select]` combo r41 + compositions r42 (from r40); compose → r43; generate → r44 | "Try compositions"; `COMPOSITIONS`, `composeWithCompositions` |
| 14 | `[human specify]` subject r45; compose with r8 → r46; generate → r47 | "Your own subject × modifiers" in `src/components/Quick.tsx` |
| 15 | prompt r48 → `[model_3 generate]~` → r49 | "Exact prompt" |
| 16 | passage r50 → `[model_3 generate]~` → r51 | "Illustrate a passage" (`mode: 'passage'`) |
| 17 | `[tool_1 compose]` r9+r12+r15+r18 → combos r29 | `composeCombos` (recomputed on every checkbox change) |
| 18 | `[tool_1 compose]` all prompt/image pairs → board records r52; `[tool_1 translate]` → board visual r53 | `generateImages` adds `BoardItem`s (`src/store.ts`); `layoutBoard` (`src/lib/layout.ts`); `src/components/Moodboard.tsx` |
| 19 | `[human select]` on the canvas r54; `[tool_1 modify]` r52_1 → r52_2; `[tool_1 translate]` → r53_2 | click / shift-click / drag-lasso; Pin, Unpin, Remove, Undo → `modifyBoard`, `undoBoard` |
