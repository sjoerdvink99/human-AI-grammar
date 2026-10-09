# System X — generate, explore and select symbolic music motifs

![Screenshot of the rebuilt app](screenshot.webp)

An interactive visual analytics app built from the Human-AI grammar design in `design.json`.
Composers give a primer melody and sampling settings. Generative "music models" (four Claude
configurations) produce collections of melodies. The app lays them out by similarity, clusters
and compares them, builds polyphonic counterpoints, and exports chosen motifs as MIDI. An
exported motif can be used as the primer for a new round.

## Run

```bash
npm install
npm run dev        # Express API on :3001 + Vite on http://localhost:5173
npm test           # vitest: the deterministic tool steps
npm run build      # type-check + production bundle
npm start          # build, then serve everything from :3001
```

Model steps call the locally installed Claude Code CLI (`claude -p --output-format json`, with
`CLAUDECODE` removed from the environment). Optional environment variables:
`MUSIC_LLM_MODEL` (e.g. `haiku`), `MUSIC_LLM_CONCURRENCY` (default 4) and `CLAUDE_BIN`.
To swap the provider, replace `callModel()` in `server/llm.ts`.

Exports are written to `./exports/<timestamp>/` and downloaded as a zip.

## Design → code

| Process | Grammar step | Code |
| --- | --- | --- |
| 1 Generate | `[human specify]` primer + sampling_settings | `src/components/GenerateView.tsx`, `ConstraintEditor.tsx`, `shared/midi.ts:melodyFromMidi` |
| 1 | `[model generate]~` | `server/generate.ts:generateSamples` / `buildPrompt` → `server/llm.ts:callModel`; output checked by `validateSamples`; streamed through `POST /api/generate` → `src/api.ts:runGeneration` |
| 1 | `[tool modify]` | `shared/constraints.ts:applyConstraints` (server, after validation) |
| 2 Explore | `[tool extract]` music_metrics | `shared/metrics.ts:computeMetrics` (run in `src/analysis.tsx`) |
| 2 | `[tool match]` similarities | `shared/similarity.ts:similarityMatrix(melodyDistance)` |
| 2 | `[tool translate]` layout | `shared/layout.ts:mdsLayout` |
| 2 | `[human specify]` view_settings | `src/components/ViewSettingsPanel.tsx` |
| 2 | `[tool translate]` overview | `src/components/Overview.tsx` + `Glyph.tsx`, `src/encoding.ts` |
| 2 | `[human select]` selected_samples | brush / click in `Overview.tsx` |
| 2 | `[tool translate]` detail_view | `src/components/DetailView.tsx` + `PianoRoll.tsx` |
| 2 | `[human select]` marked_samples | ☆ toggle in `DetailView.tsx` |
| 2 | `[tool execute]` exported_samples | `src/api.ts:exportItems` → `POST /api/export` (`shared/midi.ts:midiFromVoices`) |
| 3 Clusters | `[human specify]` clustering_settings | `src/components/ClusterView.tsx` (sidebar) |
| 3 | `[tool assign]` cluster_labels | `shared/cluster.ts:clusterSamples` |
| 3 | `[tool translate]` cluster_view | `ClusterView.tsx` (Overview with hulls) |
| 3 | `[human select]` selected_clusters | cluster list / hull click |
| 3 | `[tool extract]` cluster_summaries | `shared/cluster.ts:summarizeClusters` |
| 3 | `[tool translate]` cluster_comparison | `src/components/ClusterComparison.tsx` |
| 4 Polyphony | `[tool compose]` | `shared/polyphony.ts:composePolyphonic` |
| 4 | `[tool extract]` / `[tool match]` | `computePolyMetrics`, `polySimilarityMatrix`, `sharedVoiceLinks` |
| 4 | `[tool translate]` layout / overview / detail | `mdsLayout`, `PolyphonicView.tsx` (Overview with link lines, DetailView) |
| 4 | `[human specify]` / `[human select]` ×2 / `[tool execute]` | `PolyphonicView.tsx`, `exportItems` |
| 5 Adjust | `[human specify]` revised_filters | `src/components/AdjustPanel.tsx` (Explore sidebar) |
| 5 | `[tool modify]` | `applyConstraints` on the client. It creates a new sample version; **Revert** restores the previous one |
| 6 Reuse | `[human select]` primer_2 | "Use as primer" in `src/components/ExportsView.tsx` |
| 6 | `[human specify]`, `[model generate]~` | same `GenerateView` + `/api/generate`; each run is a new session |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
