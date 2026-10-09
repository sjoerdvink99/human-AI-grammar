# NOTES — decisions the design did not determine

The design (`design.json`) fixes the six processes, their representations and the actors. It has
no references and no images. Everything below was my choice.

## Stack and libraries

- **Frontend:** Vite + React 19 + TypeScript. **State:** zustand, with `persist` to localStorage so sessions, samples, marks and exports survive a reload.
- **Visualization:** hand-written SVG. D3 is used only for `polygonHull`, `bin` and the viridis scale. There is no charting framework.
- **Backend:** Express 5 run with `tsx`. It handles only model generation (`POST /api/generate`) and file export (`POST /api/export`). All deterministic `tool` steps are pure TypeScript in `shared/` and run in the browser (`src/analysis.tsx` recomputes them with `useMemo`). The generation constraint step also runs on the server.
- **MIDI:** `@tonejs/midi` for primer upload and export. `jszip` bundles downloads.
- **Playback:** a small WebAudio triangle/sine synth (`src/audio.ts`) at 120 BPM. No sound fonts.
- **Tests:** vitest on the tool steps and on model-output validation.

## Model provider and prompts

- Every model step goes through `callModel(prompt)` in `server/llm.ts`. It spawns `claude -p --output-format json` with `CLAUDECODE` deleted from the environment and the working directory set to the OS temp dir, writes the prompt to stdin, and returns `result`. The default timeout is 240 s. The model alias can be set with `MUSIC_LLM_MODEL`.
- **"Pretrained symbolic music generation models"** become four Claude configurations, each with its own role prompt: **Variation** (keep contour and motifs, vary details), **Continuation** (a phrase that follows the primer), **Improvisation** (free, inspired by the primer's mood and key) and **Rhythmic** (keep pitches, reshape rhythm). Defaults: Variation + Improvisation.
- **Temperature:** the CLI has no temperature parameter. The value (0–2] goes into the prompt as a verbal creativity level (five bands) and is stored with each sample for colouring and comparison. This is an approximation, not real sampling temperature.
- **One model call per (model × temperature)**, each asking for N melodies (default 8, max 16). Calls run 4 at a time, and results stream to the browser as NDJSON, so samples appear as each run finishes.
- **The prompt contains only the primer and the sampling settings,** as the design's state requires. The pitch constraints are deliberately left out of the prompt. The design assigns constraint handling to `[tool modify]`, which enforces them deterministically after generation.
- **Output format:** `{"samples": [[[pitch, start, duration], …], …]}` with MIDI pitch, onset and duration in 16th-note steps.
- **Validation** (`validateSamples`):
  - non-numeric notes and pitches outside 0–127 are discarded
  - notes are clipped to the primer's length
  - simultaneous notes are reduced to a single voice (highest pitch wins; earlier notes are cut at the next onset)
  - melodies with fewer than 3 notes, and duplicates, are dropped
  - the generation log reports dropped counts and how many notes the constraints moved

## Data formats

- Time unit: 16th-note steps in 4/4. A melody is `{notes: {pitch, start, duration}[], length}`.
- Primer upload: the track with the most notes is used, quantized to 16ths, shifted to start at 0, reduced to one voice by taking the highest note at each onset, and padded to whole bars.
- Four original demo primers (2 bars each) let users start without a MIDI file.
- Each generation run is a **session**. Sample ids are `S<session>-<n>`. The "collection" shown in the analysis views is the set of checked sessions; a new generation selects only its own session.
- Exports are Standard MIDI Files, one track per voice, written to `exports/<ISO timestamp>/<kind>-<id>.mid` and also downloaded as a zip.

## Tool algorithms

- **Constraints (`tool modify`, processes 1 and 5):** a note outside the pitch range or the allowed pitch classes moves to the nearest allowed pitch; ties go down. Rhythm is untouched.
- **Metrics:**
  - note count and density (notes per beat)
  - pitch range, mean pitch, mean absolute interval
  - stepwise ratio (intervals of 2 semitones or less), rhythmic variety (distinct durations), rest ratio
  - scale fit and key, using the best of 24 major/minor scales on a duration-weighted chroma
  - similarity to the primer
  - number of notes moved by constraints
  - the 12-bin chroma profile
- **Similarity:** `0.5 × pitch distance on the 16th grid` (|Δ|/12 capped at 1; note vs. rest = 1) + `0.3 × Jaccard distance of onsets` + `0.2 × (1 − cosine of chroma)`.
- **Layout:** classical (Torgerson) MDS using power iteration, normalised to the unit square, with tiny spiral jitter for identical samples.
- **Clustering:** agglomerative clustering on the same distance matrix, with average, complete or single linkage, cut at k = 2–12 (default 4, average linkage). Clusters are numbered by size.
- **Cluster summaries:** size, sample count per model, mean temperature, density distribution, mean chroma and estimated key, scale fit, stepwise ratio, pitch range.
- **Polyphonic composition:** I read "without overlapping notes" as *no two voices sound the same pitch at the same 16th step*. My first reading was "disjoint pitch ranges", but variations of one primer share a register, so that reading produced zero combinations in a real run. Disjoint ranges remain available as a "strict" toggle.
  - Voices are ordered low to high by mean pitch.
  - The tool enumerates all 2-, 3- and 4-voice stacks (up to 20,000 per voice count), then keeps an evenly spaced, deterministic subsample of at most N snippets (default 240), split equally across the voice counts.
  - The voice-count and maximum-snippet controls are part of the Construct button. The design has `tool compose` act directly on the samples, so these are parameters, not a new step.
  - In the real test run (32 melodies) the default rule found only 38 two-voice snippets, so 3- and 4-voice stacks may not appear with small collections.
- **Polyphonic metrics:** number of voices, density, consonance (share of sounding steps whose vertical intervals are all in {P1, m3, M3, P4, P5, m6, M6} mod 12), parallel fifths and octaves, mean spacing between adjacent voices, rhythmic independence, pitch range, chroma.
- **Polyphonic similarity:** `0.7 × average best-match monophonic distance between voices (both directions)` + `0.3 × normalised metric-profile distance`.
- **Shared-voice links:** an edge between every pair of snippets that share at least one source melody. Edge width is the number of shared voices. Links are drawn only for the hovered snippet, or for the selection when 12 or fewer snippets are selected, to avoid hairballs.

## Layout, styling and interaction

- Single page with a dark header and five tabs that follow the processes: **Generate** (processes 1 and 6), **Explore** (process 2, with process 5 in a collapsible "Adjust generated samples" section of the sidebar), **Clusters** (process 3), **Polyphony** (process 4), **Exports** (start of process 6).
- **Explore and Polyphony** use three columns: a sidebar (collection, view settings, adjust), the overview in the centre, and the detail view on the right (piano rolls, ▶ play, ☆ mark, × deselect), with a marked list and export button below it.
- **Overview interaction:** drag to brush-select, Shift to add, click a glyph to select it, mouse wheel to zoom around the cursor, Alt+drag to pan, double-click to reset. A tooltip shows key metrics, and unselected glyphs are dimmed while a selection exists.
- **View settings** (the composer's encodings):
  - Glyph: dot, mini piano roll, pitch contour, or pitch-class star (a radar of the chroma).
  - Colour by: model, temperature, session, cluster (once clustering is enabled), or any metric.
  - Size by: any metric.
  - Categorical encodings use a Tableau-like palette, continuous ones use viridis. Models have fixed colours across views.
- The detail piano roll can overlay the session's primer as dashed outlines, for comparison.
- **Cluster view:** dots with padded convex hulls labelled by cluster number. Click a hull or a row in the cluster list to select it (toggle). The comparison is a row of side-by-side columns, each with a model-distribution stacked bar, a density histogram on a shared scale, a chroma bar chart with the estimated key, and a small table of means.
- **Process 5:** "Apply" makes a new version of every sample in the collection (`version` + 1) and pushes the previous array onto a history stack (up to 10). "Revert" pops it. Starting a new generation clears this history.
- **Polyphony:** shows a "stale" warning when the monophonic collection changed after the snippets were built.
- **Process 6:** "Use as primer" on an exported monophonic motif sets the primer (tagged `export <id>`) and switches to Generate. The settings form is shared with process 1, and the next generation becomes a new session that is selected automatically.

## Verification

- `npm run build` (tsc + vite) and `npm test` (9 tests) pass.
- A headless-browser walkthrough with real Claude CLI calls went through every process:
  - generation: 4 runs, 32 samples, ~15 s
  - brush selection, marking, and MIDI export (zip download plus files on the server)
  - constraint adjustment: 95 notes moved
  - clustering and comparison of two clusters
  - polyphonic construction (38 snippets), marking and export
  - "Use as primer" from Exports
  - no console errors
- Production mode (`npm start`) was smoke-tested.

## Did the design remind me of a published system?

Yes. The design strongly resembles a visual analytics system for exploring outputs of generative
symbolic-music models, which I recall as *"Composing with AI"*-style work from the visualization
community. I believe it is by Frank Heyen, Michael Sedlmair and colleagues (University of
Stuttgart), around 2022, built around Magenta's MusicVAE / MelodyRNN models. I'm not certain of
the exact title.

Choices that came from that memory rather than from the design:

- **Model personas.** Splitting "models" into several named generators (variation, continuation, …) is loosely inspired by having several Magenta models (MelodyRNN variants, MusicVAE) side by side. The specific four personas are my own.
- **Pitch-class star glyph and mini piano-roll glyphs** in the scatterplot, and "colour by model / temperature". I remember that system showing samples as small glyphs in a DR projection.
- **Temperature lists** (several values per model, crossed with models into runs) mirror the model × temperature grid I associate with that tool.
- **Polyphonic construction by stacking monophonic samples, with links between snippets that share a voice.** The design states this too. My choice to draw the links only on hover or for a small selection is my own.

I did not consult that system or any other source. Its exact metrics, similarity measures, glyph
designs, layout method (I used MDS; the original may have used another projection) and
interaction details are all my own choices, listed above.
