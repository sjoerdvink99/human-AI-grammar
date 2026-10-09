# PLAN — System X (symbolic music sample explorer)

Design: `design.json` (6 processes, no references, no images).

## Stack (empty repo → proposed and taken as default)

- **Frontend**: Vite + React + TypeScript, D3 for scales/brush/shapes, zustand for state.
- **Backend**: Node + Express (TypeScript via `tsx`). Only the `[model generate]~` steps and file export run on the server.
- **Shared**: `shared/` holds all deterministic `tool` steps (pure TS), used by both client and server.
- **Model provider**: Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed from env) behind one function `callModel()` in `server/llm.ts`.
- **MIDI**: `@tonejs/midi` for primer import and sample export; `jszip` to bundle downloads.
- **Tests**: vitest for the tool steps.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| primer | `Melody` (notes in 16th steps) | seed melody, uploaded MIDI or demo | `shared/types.ts`, `src/components/PrimerPanel.tsx` |
| sampling_settings | `SamplingSettings` record | models[], temperatures[], samplesPerRun, pitchRange, allowedPitchClasses | `shared/types.ts`, `src/components/GeneratePanel.tsx` |
| monophonic_samples | `MonoSample[]` | id, notes, model, temperature, session, version | `src/store.ts` |
| music_metrics | `Record<id, Metrics>` table | density, range, mean pitch, mean interval, step ratio, rhythm variety, rest ratio, primer similarity, chroma | `shared/metrics.ts` |
| similarities | `number[][]` distance matrix | pairwise melodic distance | `shared/similarity.ts` |
| layout | `{id,x,y}[]` | classical MDS of similarities | `shared/layout.ts` |
| view_settings | `ViewSettings` record | glyph type, color-by, size-by | `src/components/ViewSettingsPanel.tsx` |
| overview | SVG scatter of glyphs | | `src/components/Overview.tsx` |
| selected_samples | `string[]` ids | brushed / clicked | `src/store.ts` |
| detail_view | piano rolls (+ playback) | | `src/components/DetailView.tsx` |
| marked_samples | `string[]` ids | starred motifs | `src/store.ts` |
| exported_samples | `ExportedFile[]` | .mid files written to `exports/` + zip download | `server/index.ts`, `src/components/ExportsPanel.tsx` |
| clustering_settings | record | method (agglomerative average / k-medoids), k | `src/components/ClusterPanel.tsx` |
| cluster_labels | `Record<id, number>` | | `shared/cluster.ts` |
| cluster_view | SVG cluster map + cluster bars | | `src/components/ClusterPanel.tsx` |
| selected_clusters | `number[]` | | `src/store.ts` |
| cluster_summaries | table | per-cluster model distribution, note density, chroma, consonance | `shared/cluster.ts` |
| cluster_comparison | small multiples side by side | | `src/components/ClusterComparison.tsx` |
| polyphonic_samples | `PolySample[]` | voices = mono sample ids + notes | `shared/polyphony.ts` |
| polyphonic_metrics | table | voices, consonance, parallel motion, spacing, density, crossing | `shared/polyphony.ts` |
| polyphonic_similarities | matrix | | `shared/polyphony.ts` |
| shared_voice_links | graph edges | snippets sharing a voice | `shared/polyphony.ts` |
| polyphonic_layout / overview / view_settings / selections / detail / export | same as mono | | `src/components/PolyphonicView.tsx` |
| revised_filters | record | pitch range + allowed pitch classes | `src/components/AdjustPanel.tsx` |

## Transformations

| process | actor op | implementation |
| --- | --- | --- |
| 1 | human specify | `PrimerPanel` (upload .mid / demo) + `GeneratePanel` form |
| 1 | model generate~ | `POST /api/generate` → `server/generate.ts:generateSamples` → `callModel` (one prompt per model config × temperature) |
| 1 | tool modify | `shared/constraints.ts:applyConstraints` (server, after validation) |
| 2 | tool extract | `shared/metrics.ts:computeMetrics` |
| 2 | tool match | `shared/similarity.ts:similarityMatrix` |
| 2 | tool translate (layout) | `shared/layout.ts:mdsLayout` |
| 2 | human specify | `ViewSettingsPanel` |
| 2 | tool translate (overview) | `Overview` component |
| 2 | human select | brush/click in `Overview` |
| 2 | tool translate (detail) | `DetailView` piano rolls |
| 2 | human select (mark) | star toggle in `DetailView` |
| 2 | tool execute | `exportSamples` → `POST /api/export` + zip download |
| 3 | human specify | `ClusterPanel` settings (enable toggle, method, k) |
| 3 | tool assign | `shared/cluster.ts:clusterSamples` |
| 3 | tool translate | cluster map in `ClusterPanel` |
| 3 | human select | click clusters |
| 3 | tool extract | `shared/cluster.ts:summarizeClusters` |
| 3 | tool translate | `ClusterComparison` |
| 4 | tool compose | `shared/polyphony.ts:composePolyphonic` |
| 4 | tool extract / match / translate | `polyMetrics`, `polySimilarity` + `sharedVoiceLinks`, `mdsLayout` |
| 4 | human specify / tool translate / human select ×2 / tool execute | `PolyphonicView` (reuses Overview, DetailView, export) |
| 5 | human specify | `AdjustPanel` |
| 5 | tool modify | `applyConstraints` on client, creates version 3 (revertable) |
| 6 | human select | "Use as primer" in `ExportsPanel` |
| 6 | human specify / model generate~ | same `GeneratePanel` + `/api/generate`, new session |

## Choices left open (defaults taken)

- "Pretrained music models" → four Claude prompt configurations (Variation, Continuation, Improvisation, Rhythmic) — distinct prompts.
- Temperature: Claude CLI exposes no temperature flag; it is passed into the prompt as a creativity level and recorded with each sample.
- Persistence: sessions held in the browser (localStorage); exports written to `./exports`.
- Layout: three-column workspace with mode tabs (Generate · Explore · Clusters · Polyphony · Exports).
