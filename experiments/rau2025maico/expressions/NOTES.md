# NOTES — decisions the design did not determine

The design has only the six process expressions. Its goal, process descriptions and representation descriptions are all empty, and it has no references or images. Everything below is my choice.

## Interpretation and domain

- **Domain.** I read the system as a generative *music* workbench from the identifiers (primer, monophonic/polyphonic samples, music metrics, voices). A primer melody seeds a model. The model samples many melodies, and tools analyse and visualise them.
- **`formal` medium for samples and primers.** A plain-text event notation: `C4:2 E4:2 R:1 Bb3:3`, where the duration counts 16th notes. It is parsed into `{pitch, start, dur}` notes. MIDI is the export format.
- **What a sample contains.** The model writes only a *continuation*. The tool step joins primer + continuation, so every sample starts with the primer. The piano roll shades the primer region grey.

## Model step (P1, P6 `[model generate]~`)

- **Provider.** The Claude Code CLI (`claude -p --output-format json --tools "" --system-prompt … --json-schema …`), with `CLAUDECODE` removed from the env. It sits behind `callModel()` in `server/model.js`, and `MODEL_PROVIDER=mock` swaps in a deterministic stand-in for tests.
- **One call per round.** All N samples come back in a single structured response, `{samples:[{notes}]}`. I chose this over one call per sample to keep latency at about 15 s for a round.
- **Prompts.** The system prompt says "you are a melody sampler" and explains the notation. The user prompt contains the primer, `COUNT`, the continuation length, the pitch range, a key hint and a temperature. The CLI has no temperature parameter, so the temperature is turned into a verbal "conservative ↔ wild" instruction.
- **Sampling settings fields.** Count (1–40, default 12), continuation length in 16ths (8–128, default 32), lowest/highest note (default G3–C6), temperature (0.1–2, default 1.0), and key/scale (a menu, default "follow primer").
- **Generative handling (`~`).** The UI shows a spinner with an elapsed-time counter and disables the button. Errors appear with a Retry button, a Regenerate link appears after success, and dropped outputs are listed with their reasons.
- **P1 `[tool modify]`.** Validation parses the output and drops unparseable or empty samples, samples with fewer than 3 new notes, and duplicates. It trims each sample to the primer plus the requested length and folds out-of-range pitches by octaves.
- **P6 has no `[tool modify]` in the design.** That round skips trimming and range folding. Parsing, de-duplication and the 3-note minimum still apply, because the output must at least be valid notation. The set is labelled `monophonic_samples_4`.

## Versions and state

- **Versions in "Sample sets".** Each round or filtered version of `monophonic_samples` is an entry in a "Sample sets" list in the sidebar. Earlier versions stay available, and clicking one makes it active. Explore, Clusters and Polyphony all work on the active set. Changing the set recomputes the analysis and resets clusters and polyphony.
- **Sample IDs.** IDs look like `R<round>-<nn>` and stay the same across filtered versions.
- **Persistence.** None beyond the browser session: state lives in memory. Exported MIDI files are written to `exports/<kind>-<timestamp>/`.

## P2 explore (also reused for P4)

- **Metrics (13).** Note count, pitch range, mean pitch, notes per bar, mean |interval|, largest leap, stepwise ratio, repeated-note ratio, rest ratio, rhythm variety, pitch-class entropy, scale fit (best major key), and direction changes.
- **Similarity.** 0.5 × normalised Euclidean metric distance plus 0.5 × normalised edit distance between interval sequences, so transposed copies count as similar.
- **Layout.** Classical MDS (power iteration), so it is deterministic. I chose it over t-SNE/UMAP for simplicity and stability.
- **View settings.** X and Y each take either an MDS dimension or any metric. Colour (sequential ramp) and size can each be set to any metric, and labels can be toggled.
- **Overview.** An SVG scatter. Clicking selects a point, dragging brushes a region, and shift adds to the selection. Unselected points dim.
- **Detail view.** One card per selected sample (at most 20), each with a piano roll, a ▶ WebAudio play button, the full metric line and a "mark" checkbox. The play button is an addition the design doesn't name; it seemed necessary for judging music.
- **Metrics table.** A sortable table of all items under the overview. Clicking a row selects that item.
- **Export (`[tool execute]`).** `POST /api/export` writes one Standard MIDI File per marked item (format 1, one track per voice, 120 bpm). Download links appear in the Exports tab.

## P3 clusters

- **Clustering settings.** Method is k-medoids (deterministic farthest-first initialisation) or agglomerative average-linkage, both on 1 − similarity. k defaults to 4.
- **Cluster view.** The P2 MDS layout coloured by cluster (categorical palette). Clicking a point, a brushed region or a cluster chip toggles which clusters are selected.
- **Summaries and comparison.** Mean metrics per selected cluster. The comparison is a grouped horizontal bar chart: one row per metric and one bar per cluster. Bar lengths are normalised across all samples and the labels show raw means. A summary table sits below the chart.

## P4 polyphony

- **No compose settings.** The design has no human step before `[tool compose]`, so I added no settings form. The defaults are fixed: 2-voice combinations of all samples, and the 30 most consonant are kept.
- **Trigger.** Composition runs automatically when the Polyphony tab opens or when the active set changes while that tab is open.
- **Voice arrangement.** The voice with the higher mean pitch goes on top. Lower voices are dropped by octaves until they sit at least 5 semitones below.
- **Polyphonic metrics.** Consonance ratio, voice crossings, parallel 5ths/8ves, rhythmic independence, total range and notes per bar.
- **Similarity and links.** Polyphonic similarity is 0.5 × metric distance plus 0.5 × (1 − Jaccard of voice IDs). Shared-voice links are drawn as lines in the overview, and links touching the selection are highlighted orange.

## P5 filters

- **Fields.** Min/max notes, max leap, min scale fit, max repetition, and lowest/highest pitch. Defaults: min 6 notes, max leap 12, range C3–E6.
- **Result.** Applying the filters creates a new `monophonic_samples_3` version and activates it. The removed samples are listed with their reasons.

## P6 re-prime

- **Selecting the primer.** The Exports tab has a "Use as primer" button on each exported mono sample. It copies the whole sample into the primer field, marks the source, and flashes the sampling panel. The user then adjusts the settings and generates.

## Stack, layout and style

- **Stack.** Zero-dependency Node 20 `http` server and vanilla ES modules. `public/shared/music.js` is shared by the browser and the server. Tests use `node:test`.
- **Layout.** A fixed left sidebar holds generation, sample sets and filters. Tabs on the right hold Explore, Clusters, Polyphony and Exports.
- **Style.** System font, light theme, a dark-navy header and a blue accent. Piano rolls have bar lines and shaded black-key rows, and voices are coloured blue, orange and green.
- **Presets.** Four short original primer melodies.

## Verification

- `npm test`: 7/7 pass.
- I ran a headless Chromium walkthrough with the real Claude CLI. It generated 14 samples, brushed, marked and exported 4 MIDI files, applied filters (13 kept), clustered with k=3 and compared 2 clusters, composed 30 polyphonic pieces with 122 links and exported one, then re-primed from an exported sample to produce Round 2 (`monophonic_samples_4`). No console errors. Every transformation in the design was reachable.

## Did the design remind me of a published system?

Yes, broadly. The combination of *primer melody + sampling settings → many monophonic samples from a generative model → metrics/similarity projection → selection, clustering, combining melodies into polyphony → MIDI export → re-priming with a chosen sample* reminded me of:

- Google Magenta's melody models (MelodyRNN / MusicVAE). They use a primer melody, a temperature and a number of outputs, and write MIDI.
- Visual-analytics research papers that explore large sets of samples from such models with projections and clustering.

I can't name one specific paper with confidence, and I did not look anything up.

Choices that came from that background knowledge rather than from the design:

- Treating "primer" as a seed melody that the model *continues*, with samples that include the primer.
- Making "temperature" a sampling setting, and putting count/length/range next to it.
- Quantising time to 16th-note steps and exporting Standard MIDI Files.
- Using musically motivated features (scale fit, pitch-class entropy, stepwise motion, leaps, consonance, parallel fifths, voice crossings) for the metrics.
- Building polyphony by stacking existing monophonic samples as voices, and treating "shared voice" as the link between polyphonic samples.
