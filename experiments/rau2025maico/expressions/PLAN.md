# PLAN — System X (generative melody sampling + visual exploration)

The design gives no goal, descriptions, references or images. From the identifiers
(primer, sampling_settings, monophonic/polyphonic samples, music metrics, voices,
export) I read it as: **a visual-analytics workbench for exploring many melodies
sampled from a generative music model**, with filtering, clustering, voice
combination, export, and re-priming from an exported sample.

Defaults taken (no confirmation round, per experiment instructions):

| Choice | Default |
| --- | --- |
| Stack | Zero-dependency Node 20 HTTP server + vanilla ES-module frontend, SVG views |
| Model provider | `claude -p --output-format json --json-schema … --tools ""`, CLAUDECODE env removed, behind `callModel()` in `server/model.js` |
| Music `formal` encoding | Text notation, one token per event: `C4:2` (pitch+octave : duration in 16th steps), `R:2` for rests; parsed to `{pitch, start, dur}` notes |
| Persistence | In-memory on the client; exports written as `.mid` files to `exports/` |
| Layout | Left sidebar (generation, filters, history); main tabs: Explore, Clusters, Polyphony, Exports |

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| primer | `string` (notation) | short seed melody | `public/app.js` state.primer |
| sampling_settings | record | count, steps, temperature hint, pitch range, scale hint | state.samplingSettings |
| monophonic_samples | `Sample[]` `{id,text,notes,round,parent}` | versions: _1 raw model output, _2 after validation filter, _3 after human filters, _4 re-primed round | state.rounds / state.samples |
| music_metrics | table sample × metric | 12 melodic features | `public/shared/music.js` extractMetrics |
| similarities | matrix | pairwise similarity (interval edit + metric distance) | music.js similarityMatrix |
| layout | `{id,x,y}[]` | classical MDS of distances | music.js mdsLayout |
| view_settings | record | x/y mode, color-by, size-by, labels | state.viewSettings |
| overview | SVG scatter | | `public/views.js` scatter |
| selected_samples | id[] | brushed / clicked | state.selected |
| detail_view | SVG piano rolls + metric table | | views.js pianoRoll |
| marked_samples | id[] | checkboxes in detail view | state.marked |
| exported_samples | `Sample[]` + .mid files | | server `/api/export` |
| clustering_settings | record | method (k-medoids / agglomerative), k | state.clusteringSettings |
| cluster_labels | int per sample | | music.js kMedoids / agglomerative |
| cluster_view | SVG scatter coloured by cluster | | |
| selected_clusters | int[] | | |
| cluster_summaries | table cluster × mean metric | | music.js clusterSummaries |
| cluster_comparison | SVG grouped bars | | views.js groupedBars |
| polyphonic_samples | `Poly[]` `{id, voices:[sampleId], notes per voice}` | | music.js composePolyphonic |
| polyphonic_metrics | table | consonance, crossings, parallel motion, rhythmic independence, range… | music.js polyMetrics |
| polyphonic_similarities | matrix | | |
| shared_voice_links | graph | edges between pieces sharing a voice | music.js sharedVoiceLinks |
| polyphonic_layout / view_settings / overview / selected / detail / marked / exported | same as mono | | |
| revised_filters | record | min/max notes, pitch range, max leap, min scale fit, dedupe | state.filters |

## Transformations

| # | Actor op | Implementation |
| --- | --- | --- |
| P1 | human specify | sampling settings form (+ primer editor) |
| P1 | model generate~ | `POST /api/generate` → `generateSamples()` → `callModel()` |
| P1 | tool modify | `validateSamples()` (parse, clip, trim, dedupe) server side |
| P2 | tool extract | `extractMetrics()` |
| P2 | tool match | `similarityMatrix()` |
| P2 | tool translate | `mdsLayout()` |
| P2 | human specify | view-settings toolbar |
| P2 | tool translate | `scatter()` render overview |
| P2 | human select | click / brush in overview |
| P2 | tool translate | `renderDetail()` piano rolls |
| P2 | human select | "mark" checkboxes |
| P2 | tool execute | `POST /api/export` → MIDI writer |
| P3 | human specify | clustering form |
| P3 | tool assign | `kMedoids()` / `agglomerative()` on similarities |
| P3 | tool translate | cluster scatter |
| P3 | human select | cluster chips / click |
| P3 | tool extract | `clusterSummaries()` |
| P3 | tool translate | grouped bar comparison |
| P4 | tool compose | `composePolyphonic()` |
| P4 | tool extract / match / translate | `polyMetrics()`, `similarityMatrix()` + `sharedVoiceLinks()`, `mdsLayout()` |
| P4 | human specify → … → tool execute | same explorer component as P2, links drawn in overview |
| P5 | human specify / tool modify | filter form → `applyFilters()` → new version of samples |
| P6 | human select | "Use as primer" in Exports tab |
| P6 | human specify / model generate~ | same generation form → new round |

No steps added beyond the design.
