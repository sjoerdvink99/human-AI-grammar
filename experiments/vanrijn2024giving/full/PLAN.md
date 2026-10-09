# PLAN — System X (robot voice matching & prediction)

The design has no references and no images. The repository is empty, so the stack below is my
recommended default, taken without waiting for confirmation (per experiment instructions).

## Stack (recommended default)

- **Backend**: Node + TypeScript (`tsx`), Express. Persistence in a JSON file (`data/db.json`), audio as WAV files in `data/audio/`.
- **Frontend**: React + Vite + TypeScript, plain CSS, no router (three modes as tabs: Participant / Researcher / Designer).
- **Model provider**: one function `callModel()` in `server/model.ts` that spawns `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the env. Swappable.
- **Image features**: `sharp` (rasterises SVG/PNG/JPEG to a small thumbnail for visual similarity).

### The text-to-speech problem
The design's `model` is a text-to-speech model, but the only model available is Claude through the CLI, which cannot emit audio.
Default: split TTS into (a) the *model* step — Claude acts as the TTS acoustic front-end and, given the sentence and a batch of
speaker embeddings, returns a validated JSON "speech score" (ARPAbet phonemes with durations, stress and pitch targets, plus per-embedding
acoustic voice parameters), and (b) a deterministic formant vocoder that renders the score to a WAV (`speech_1`). The vocoder is part of
`model translate` (it only turns the model output into samples) and lives behind the same `synthesizeSpeech()` function, so a real TTS
can replace both at once.

## Representations

| id | type | contents | file |
|---|---|---|---|
| robot_images | `Robot[]` (`imageUrl`) | 12 procedurally drawn SVG robots, plus uploads | `server/seed.ts`, `shared/types.ts` |
| sentences | `string[]` | sentences the voices speak | `server/seed.ts` |
| voice_configs | `VoiceConfig {dims[5], speed, effect}` per robot, with version history | `shared/types.ts`, `server/matching.ts` |
| speaker_embeddings | `number[8]` (named axes) | `server/voicePipeline.ts` |
| speech | WAV file per (sentence, embedding) | `server/tts.ts`, `server/synth.ts` |
| voices | WAV after speed+effect; final voice per robot | `server/audiofx.ts`, `server/voicePipeline.ts` |
| slider_choices | `MatchResponse {participant, value}` | `server/matching.ts` |
| image_tags / voice_tags | `TagChain.tags[]` (text, ratings, flags, removed) | `server/tagging.ts` |
| image_tag_feedback / voice_tag_feedback | `TagFeedback {tagId, rating 1–5, flag}` | `server/tagging.ts` |
| literature_labels | `string[]` | `server/seed.ts` |
| attributes | `string[]` (target 40) | `server/store.ts` |
| image_ratings_raw / voice_ratings_raw | rows `{participant, itemId, attribute, value 1–5}` | `server/rating.ts` |
| image_ratings / voice_ratings | table items × attributes (means, n) | `server/rating.ts` |
| perceptual_factors | loadings 40×7, robot factor scores, factor names | `server/analysis.ts` |
| selected_robot | robot id | `web/src/views/Designer.tsx` |
| visual_voice_candidates / visual_similarities | `Candidate[]` with `similarity` | `server/analysis.ts` |
| target_profile | `number[7]` | `web/src/views/Designer.tsx` |
| profile_voice_candidates / profile_similarities | `Candidate[]` with `similarity` | `server/analysis.ts` |

## Transformations

| process | step | implementation | file |
|---|---|---|---|
| 1 | tool_1 translate | `configToEmbedding()` (latent dims → 8-d speaker embedding via fixed mixing matrix) | `server/voicePipeline.ts` |
| 1 | model translate ~ | `synthesizeSpeech()` → `callModel()` + formant vocoder | `server/tts.ts`, `server/synth.ts` |
| 1 | tool_1 modify | `applySpeedAndEffect()` (WSOLA time-stretch + effect chain) | `server/audiofx.ts` |
| 1 | human select | slider (7 snap points) / effect buttons, audio plays on change | `web/src/views/MatchTask.tsx` |
| 1 | tool_2 compose (loop) | `composeIteration()` median / majority vote → next config version | `server/matching.ts` |
| 2,3 | human assign / evaluate / assign | tag task: rate & flag existing tags, add new tags | `web/src/views/TagTask.tsx` |
| 2,3 | tool_2 modify (loop) | `applyTagSubmission()` (remove at 2 flags, add, stop at 10 participants) | `server/tagging.ts` |
| 4 | human select | attribute picker: image tags, voice tags, literature labels side by side | `web/src/views/AttributeSelect.tsx` |
| 5,6 | human evaluate | 5 random attributes, five-point sliders | `web/src/views/RateTask.tsx` |
| 5,6 | tool_2 compose | `aggregateRatings()` | `server/rating.ts` |
| 7 | tool_3 extract | `factorAnalysis()` principal-axis extraction + Varimax, 7 factors | `server/analysis.ts` |
| 8 | human select | searchable robot gallery | `web/src/views/Designer.tsx` |
| 8 | tool_3 match | `matchByRobot()` image-feature cosine similarity | `server/analysis.ts` |
| 9 | human specify | 7 factor sliders | `web/src/views/Designer.tsx` |
| 9 | tool_3 match | `matchByProfile()` distance in factor space | `server/analysis.ts` |

## Open choices and defaults

- Crowd simulated by participant IDs (localStorage, "New participant" button); thresholds (5 responses/iteration, 16 iterations, 10 taggers, 40 attributes, 5 ratings each, 7 factors) are editable in Researcher → Settings so the app can be demoed by one person.
- Dimension schedule per robot: latent 1–5, speed, effect, repeated, truncated to 16 iterations.
- `voices_1` exist once a robot finishes its 16 iterations; processes 3, 6, 8, 9 use only finished robots.
- Process 7 is triggered by a researcher button; process 5/6 aggregation runs on every submission.
- No steps added beyond the design.
