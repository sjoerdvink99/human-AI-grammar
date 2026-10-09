# System X — semantic exploration of a text table

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 10 processes). See `PLAN.md` for how each opaque
identifier (`r1` … `r46`) was interpreted and `NOTES.md` for every decision the design left open.

## Run

```bash
npm install
npm run dev        # API on :8787 and UI on http://localhost:5173
# or
npm start          # production build served by the API on :8787
```

Requires the Claude Code CLI (`claude`) on `PATH` and logged in. All model steps call
`claude -p --output-format json` with `CLAUDECODE` removed from the environment, through the
single function `callModel()` in `server/model.ts`. Set `CLAUDE_BIN` to point at another binary.

Checks: `npm run typecheck`, `npm test` (deterministic tools), `npm run build`.

## Design → code

| Process | Step | Actor op | Code |
| --- | --- | --- | --- |
| 1 | r1 → r2 | human compose | `src/components/PipelineEditor.tsx` (default from `defaultPipeline()` in `src/lib/pipeline.ts`) |
| 1 | → r3 | human specify | `src/components/EmbedConfigForm.tsx` |
| 1 | r1 + r2 + r3 → r4* | model_1 translate~ | `runEmbed()` in `src/App.tsx` → `POST /api/embed` → `embedTexts()` in `server/steps.ts` |
| 2 | → r5 + r6 | human specify | search form in `src/components/SearchTab.tsx` |
| 2 | r5 → r7 | model_1 translate~ | `run()` in `SearchTab.tsx` (query embedding) |
| 2 | r4 → r8* | model_1 translate~ | `run()` in `SearchTab.tsx` (document embedding; the server cache returns r4 unchanged) |
| 2 | r7 + r8 + r6 → r9* + r10* | tool_2 match | `matchByCosine()` in `src/lib/vector.ts` |
| 2 | → r11 | tool_1 translate | `src/components/ResultsTable.tsx` |
| 3 | r10 → r12 | tool_1 translate | `src/components/ScoreHistogram.tsx` |
| 3 | → r13 | human specify | drag / input on the histogram |
| 3 | → r9_2 | tool_1 select | `filtered` in `SearchTab.tsx` |
| 4 | → r14 | human specify | `src/components/KeywordTab.tsx` |
| 4 | → r15* | tool_1 match | `keywordMatch()` in `src/lib/keyword.ts` |
| 4 | → r16 | tool_1 translate | `ResultsTable.tsx` |
| 5 | → r17 + r18 | human specify | form in `src/components/ThemesTab.tsx` |
| 5 | → r19* | model_2 extract~ | `buildThemes()` in `src/lib/themes.ts` → `POST /api/extract` → `extractPhrases()` |
| 5 | → r20* | model_2 translate~ | `buildThemes()` → `POST /api/embed` with `role: "model_2"` |
| 5 | → r21* | tool_3 assign | `kmeans()` in `src/lib/kmeans.ts` |
| 5 | → r22* | tool_1 extract | `nameClusters()` in `src/lib/tfidf.ts` |
| 6 | → r23* | human select | theme chips in `ThemesTab.tsx` |
| 6 | → r24* | tool_1 select | `inSelected` in `ThemesTab.tsx` |
| 6 | → r25 | human specify | drill-down query field |
| 6 | → r26, r27* | model_1 translate~ ×2 | `runDrill()` in `ThemesTab.tsx` |
| 6 | → r28* | tool_2 match | `matchByCosine()` |
| 6 | → r29* … r32* | model_2 extract~, model_2 translate~, tool_3 assign, tool_1 extract | `buildThemes()` again |
| 7 | r4 → r33 | tool_4 translate | `project2d()` in `src/lib/project.ts` (UMAP, PCA for < 15 points) |
| 7 | → r34 | tool_1 translate | scatter in `src/components/MapTab.tsx` |
| 7 | → r35 | human select | rectangle brush |
| 7 | → r36*, r37 | tool_1 select, translate | `selected` + `ResultsTable` |
| 8 | → r38 | human specify | graph settings in `src/components/ThemeGraphPanel.tsx` |
| 8 | → r39 | tool_1 compose | `composeThemeGraph()` in `src/lib/themeGraph.ts` |
| 8 | → r40 | tool_1 translate | SVG node-link view in `ThemeGraphPanel.tsx` |
| 8 | → r41 | human select | click a node or link |
| 8 | → r42*, r43 | tool_1 select, translate | `items` + `ResultsTable` |
| 9 | r2 + r44 → r45 | human specify, tool_1 translate | export in `src/components/PipelinePanel.tsx` |
| 10 | r45 + r46 → r2 | human specify, tool_1 translate | import + `validatePipeline()` in `src/lib/pipeline.ts` |
