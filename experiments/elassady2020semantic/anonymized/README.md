# System X — concept cluster workbench

![Screenshot of the rebuilt app](screenshot.webp)

A runnable implementation of the Human-AI grammar design in `design.json`. The design is anonymised
(no goal or descriptions), so the interpretation is set out in `PLAN.md` and every open decision is listed in `NOTES.md`.

Load a corpus of short documents with numeric attributes. The deterministic steps mine key phrases.
An LLM turns those phrases into concepts. You weight the concepts, and the documents are clustered in
concept space. A decision tree is then trained to explain the clusters in terms of the concepts. You can
explore the tree, move documents between clusters, review the reassignments the tree suggests, re-lay-out
the map by a numeric attribute, and retrain the tree.

## Run

```bash
npm install
npm run dev          # Vite on :5173 + API on :3001 (open http://localhost:5173)
# or
npm run build && npm start   # single server on http://localhost:3001
npm test             # vitest
npm run typecheck
```

The only model step (`[model_1 extract]`) calls the local Claude Code CLI
(`claude -p --output-format json --json-schema …`, CLAUDECODE removed from the environment) through
`callModel()` in `server/model.ts`. To switch providers, replace that one function. Set `CLAUDE_BIN` to use a different binary.

CSV upload: one `text` column. Every other all-numeric column becomes a numeric attribute (r2).

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool_1 extract]` r1 → r3 key phrases | `extractPhrases` — `src/lib/text.ts` |
| 1 | `[model_1 extract]` r3 → r4 concepts | `extractConcepts`, `validateConcepts` — `server/concepts.ts`; `callModel` — `server/model.ts`; client `src/api.ts` |
| 1 | `[tool_2 expand]` r4 → r5 doc×concept scores | `expandConcepts` — `src/lib/text.ts` |
| 1 | `[human modify]` r5_1 → r5_2 weights | sliders in `src/components/ConceptPanel.tsx` |
| 1 | `[tool_1 evaluate]` → r6 concept quality | `evaluateConcepts` — `src/lib/text.ts` |
| 1 | `[tool_3 translate]` → r7 2D layout | `projectDocs` — `src/lib/layout.ts` |
| 1 | `[tool_4 assign]` → r8 clusters | `assignClusters` — `src/lib/cluster.ts` |
| 1 | `[tool_4 modify]` → r9 training set | `buildTrainingSet` — `src/lib/cluster.ts` |
| 1 | `[model_2 train]` → r10 decision tree | `trainTree` — `src/lib/tree.ts` |
| 1 | `[tool_4 translate]` → r11 map, r12 tree view | `src/components/ClusterMap.tsx`, `src/components/TreeView.tsx` |
| 2 | `[human select]` r12 → r13 node | click a node in `TreeView` |
| 2 | `[tool_4 select]` → r14 docs at node | `docsAtNode` — `src/lib/tree.ts`, shown in `NodeDocs.tsx` |
| 2 | `[human select]` → r15 document | click in the list in `NodeDocs.tsx` |
| 2 | `[tool_4 extract]` → r16 concept passages | `highlightConcepts` — `src/lib/text.ts` |
| 3 | `[human select]` → r17 map selection | click / shift-click / drag in `ClusterMap.tsx` |
| 3 | `[human specify]` → r18 edit op | "Move to … / + new cluster" in `EditBar.tsx` |
| 3 | `[tool_4 modify]` r8 → r8 (loop) | `applyClusterEdit` — `src/lib/cluster.ts`; history + undo in `App.tsx` |
| 4 | `[tool_5 evaluate]` → r19 disagreement | `disagreement` — `src/lib/suggest.ts` |
| 4 | `[tool_5 assign]` → r20 suggestions | `makeSuggestions` — `src/lib/suggest.ts` |
| 4 | `[tool_5 select]` → r21 + r22 | top suggestion in `SuggestionPanel.tsx`, ring + arrow in `ClusterMap.tsx` |
| 4 | `[human select]` → r23 accept/reject | buttons in `SuggestionPanel.tsx` |
| 4 | `[tool_4 modify]` r8 → r8 (loop) | `applyClusterEdit` |
| 5 | `[human specify]` → r24 layout | "Arrange x-axis by" menu in `App.tsx` |
| 5 | `[tool_3 translate]` → r7_2 | `relayout` — `src/lib/layout.ts` |
| 5 | `[tool_4 translate]` → r11_2 | `ClusterMap.tsx` re-render |
| 6 | `[human specify]` → r25 depth | "Max depth" menu in `App.tsx` |
| 6 | `[tool_4 modify]` r9 → r9_2 | `relabel` — `src/lib/cluster.ts` |
| 6 | `[model_2 train]` → r10_2 | `trainTree` |
| 6 | `[tool_4 translate]` → r12_2 | `TreeView.tsx` re-render |
