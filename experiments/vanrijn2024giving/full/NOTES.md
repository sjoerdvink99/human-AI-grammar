# NOTES: decisions the design did not determine

## Stack and infrastructure
- **Libraries**: Node 20, TypeScript and `tsx`. The backend uses Express, `multer` for image upload, `zod` to validate model output and `sharp` to rasterise images for visual similarity. The frontend uses React 18 and Vite, with plain CSS and no router (the mode is kept in the URL hash).
- **Persistence**: a single JSON file (`data/db.json`), with WAV files in `data/audio/` and robot images in `data/images/`. There is no database.
- **Model provider**: one function, `callModel()` in `server/model.ts`. It spawns `claude -p --output-format json --tools "" --model sonnet --system-prompt … --json-schema …` with `CLAUDECODE` removed from the environment. It reads `structured_output`, validates it with zod and retries once on failure. At most 3 calls run at once.
- **Crowd simulation**: participants are anonymous IDs stored in localStorage. A **New participant** button simulates the next crowd worker. There is no recruitment, payment or consent flow.

## The text-to-speech step (`[model translate]~`)
- The design's model is a TTS model, but the only model available is Claude, which cannot output audio. So the model step is split into two parts:
  1. Claude acts as the **acoustic front-end**. Given the sentence and a *batch* of speaker embeddings, it returns ARPAbet phonemes with durations, stress and pitch targets in semitones, plus one set of acoustic voice parameters per embedding: f0, pitch range, formant scale, breathiness, jitter, open quotient, tempo and spectral tilt.
  2. A deterministic **formant vocoder** (`server/synth.ts`) renders that output to a 22.05 kHz WAV. It uses a Rosenberg glottal pulse and five cascaded Klatt resonators, plus noise for frication.
  Both parts sit behind `synthesizeSpeech()`, so a neural TTS can replace them. The audio sounds synthetic and robotic.
- **Batching**: one model call covers every slider position of a trial (7 embeddings, about 7–10 s). All options therefore share the same phonemes and prosody, so only the voice changes between them.
- **Speaker embedding**: 8 named axes (size, pitch height, pitch variability, breathiness, roughness, tension, tempo, brightness). The prompt tells Claude what each axis means.
- **voice_configs**: 5 latent dimensions in [-2, 2], plus speed (0.7–1.4×) and one effect from {none, robotic, metallic, echo, reverb, chorus, telephone}. `tool_1 translate` maps the latent dimensions to the embedding through a fixed 8×5 mixing matrix, so each slider moves several perceptual axes at once, like principal components would.
- **Caching**: speech is cached by hash(sentence + rounded embedding), and the modified voice by hash(speech + speed + effect). Because of the cache, regenerating only happens after a failed call; a **Regenerate** button appears when synthesis fails.
- **tool_1 modify**: speed changes use WSOLA time-stretching, so pitch is preserved. The effects are a 60 Hz ring modulator (robotic), a short feedback comb (metallic), a 200 ms echo, a 4-comb Schroeder-style reverb, a modulated-delay chorus and a band-pass with saturation (telephone).

## Process 1 interaction details
- Each iteration adjusts one parameter. The schedule is latent 1–5, then speed, then effect, repeated and cut off at 16 iterations, which is configurable.
- **Slider**: 7 discrete snap positions. Audio plays whenever the slider moves. Submitting is only possible after the participant has listened at least once. The effect is chosen with 7 buttons instead of a slider.
- **Assignment**: the participant gets the robot whose current iteration is closest to complete and that they have not answered yet.
- **Aggregation**: once N = 5 responses are in (configurable), `tool_2 compose` takes the median, or the majority vote for the effect. On a tie, the current effect wins. Every round's choices and its before/after config are kept as the version history, and the Researcher → Progress tab shows them as "rounds".
- **The sentence** rotates per robot and iteration across 4 seed sentences. The final voice (`voices_1`) is rendered with the first sentence.
- **voices_1 availability**: voices exist only for robots that have finished matching. Processes 3, 6, 8 and 9 use only those robots.

## Processes 2 and 3 (tagging)
- **First participant**: proposes free-text tags as chips; at least one is required.
- **Later participants**: rate every existing tag on a 1–5 scale ("how well does it describe") or flag it, then may add new tags.
- **Tag normalisation**: tags are lowercased, whitespace is collapsed, and they are limited to 40 characters. Duplicates are ignored, and a removed tag cannot be re-added.
- **Removal and completion**: a tag is removed after 2 flags. An item is complete after 10 participants (configurable).
- **Voice tagging** hides the robot picture.

## Process 4 (attribute selection)
- **Layout**: three columns of checkboxes: image tags (with how many robots have them and their mean rating), voice tags, and literature labels. A badge marks words that occur in more than one source, and a counter shows "n / 40".
- **Saving**: saving is allowed with any non-zero count. The design says 40, but I do not enforce it so small demos still work.
- **Literature labels**: I wrote a seed list of 54 common HRI and voice descriptors (Godspeed-like terms and voice-quality terms) myself.

## Processes 5 and 6 (ratings)
- **Task**: five attributes per participant on a 1–5 slider (not at all … extremely). The attributes are randomised but favour those with the fewest ratings for that item. The participant must move every slider once.
- **Aggregation**: `tool_2 compose` computes the mean and count per item × attribute. The result is shown as a heat-map table, with raw CSV export.

## Process 7 (factor analysis)
- **Trigger**: a researcher button.
- **Method**: principal-axis factoring on the correlation matrix, then Varimax with Kaiser normalisation, run on the aggregated image ratings. Missing cells are filled with the attribute mean.
- **Number of factors**: 7 (configurable), capped by the number of rated robots minus 1.
- **Factor scores**: least squares, Z·L·(LᵀL)⁻¹.
- **Factor names**: the two attributes with the highest absolute loading, written as "not x" when the loading is negative.

## Processes 8 and 9 (designer tool)
- **Process 8 similarity**: cosine similarity between visual descriptors (a 12×12 RGB thumbnail plus a 27-bin colour histogram, computed with `sharp`), mapped to 0–1. It returns the top 5 matched robots and their voice configurations. Because all seed images share a background, the scores are compressed (about 0.9–1.0) and only the ranking is meaningful.
- **Process 9 sliders**: one per factor, covering the robots' factor-score range plus padding.
- **Process 9 similarity**: 1 / (1 + RMS distance in factor space). Results update live (200 ms debounce).
- **Download**: a JSON file with the robot name, similarity and voice_config for each candidate.

## Content and look
- **Robot images**: 12 robots drawn procedurally as SVG, varying body shape, proportions, colours, eyes, antenna, arms and wheels or legs. Researchers can upload more PNG, JPG, SVG or WebP images.
- **Style**: neutral blue/grey, card layout, a top bar with modes and a sidebar for the participant studies.

## Verification
- `npm run typecheck`, `npm test` (6 unit tests) and `vite build` pass.
- `npm run e2e` ran every process against a fresh server with real Claude calls and finished with "ALL PROCESSES OK". Process 1 took about 4 minutes for 12 robots × 2 iterations.
- I checked all three modes with headless-browser screenshots.

## Did the design remind me of a published system?
Yes. It closely matches **"Giving Robots a Voice: Human-in-the-Loop Voice Creation and Open-Ended Labeling"** (van Rijn et al., CHI 2024). As I remember it, that paper uses Gibbs Sampling with People, run in the PsyNet experiment framework, to create robot voices for robot pictures from a robot image database. It follows with open-ended tagging chains, attribute ratings and factor analysis, and ends in an interactive voice-prediction tool.

Choices that came from that recollection rather than from the design:
- Treating `voice_configs` as **coordinates in a low-dimensional, PCA-like latent space over speaker embeddings**, plus speed and effect. Each matching iteration moves one of these coordinates while the others stay fixed, which is how I remember the Gibbs-sampling setup. The design only says "one voice parameter at a time".
- Reading tool_2 ("adaptive human-in-the-loop experiment framework") as a PsyNet-like chain system: per-robot chains, per-iteration response quotas and participant-to-chain assignment.
- Using a fixed latent-to-embedding mixing matrix to imitate principal components.

These choices did *not* come from the paper: the robot images (procedural, not the original database), the literature label list, the sentences, the Claude-plus-formant-vocoder TTS, the effect set, the image features for process 8 and every UI detail. I do not remember those specifics, and I did not look anything up.
