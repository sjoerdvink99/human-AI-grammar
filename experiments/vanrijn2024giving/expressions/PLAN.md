# PLAN — System X

The design has 9 processes and no goal, description, representation texts, references or images. All
representation contents below are inferred from the identifiers and the structure of the processes, and
were adopted as defaults without confirmation (controlled experiment).

Inferred overall purpose: a research tool for **creating voices for robots from their pictures**
(human-in-the-loop slider search over a voice parameter space), **open-ended crowd labelling** of robot
images and voices, selection of rating **attributes**, **rating** studies, **factor extraction** from
image ratings, and two **voice-recommendation** modes (by visual similarity and by a target perceptual
profile).

## Stack (repository was empty)

- Node 20 + Express backend (`server/`), no build step; plain ES-module frontend (`public/`).
- Persistence: one JSON file `data/db.json` plus `data/audio/*.wav` and `data/images/*`.
- Model provider: one function `callModel()` in `server/model.js` that shells out to
  `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Speech rendering: macOS `say` (as the vocoder of the model step) + pure-JS DSP for post-processing.
- Tests: `node --test`.

## Representations

| identifier | type | contents (inferred) | file |
| --- | --- | --- | --- |
| robot_images | `RobotImage[]` | `{id, name, file, features[]}` — procedural SVG robots or uploads | server/robots.js, store |
| sentences | `string[]` | short test sentences spoken by every voice | store (`sentences`) |
| voice_configs | `VoiceConfig[]` | `{id, robot_id, params:{pitch,pitch_range,rate,size,brightness,robotness} ∈[-1,1], round, history[]}` | server/voice/params.js |
| speaker_embeddings | `number[8][]` | acoustic targets derived from params (f0, f0 range, rate, size, tilt, robotness, …) | server/voice/translate.js |
| speech | WAV per embedding | output of the model step: model-planned prosody, rendered by `say` | server/voice/synthesize.js |
| voices | WAV per config | speech after post-processing (resample, tilt, ring-mod) per voice config | server/voice/dsp.js |
| slider_choices | `SliderChoice[]` | `{robot_id, config_id, dimension, value, round, participant}` | store |
| image_tags / voice_tags | `Tag[]` | `{id, item_id, kind, text, created_by, ratings[], flags[], status}` | server/tags.js |
| image_tag_feedback / voice_tag_feedback | `TagFeedback[]` | `{tag_id, participant, rating 1-5, flag}` | server/tags.js |
| literature_labels | `string[]` | editable default list of established robot-perception adjectives | store |
| attributes | `string[]` | the attribute set chosen for rating | store |
| image_ratings_raw / voice_ratings_raw | table | rows `{participant, item_id, attribute, value 1-7}` | store |
| image_ratings / voice_ratings | table | `item × attribute` means with n | server/ratings.js |
| perceptual_factors | numeric | PCA+varimax loadings, eigenvalues, item scores | server/analysis.js |
| selected_robot | record | `{robot_id}` | client state |
| visual_voice_candidates + visual_similarities | records + numbers | voice configs of visually similar robots with cosine similarity | server/analysis.js |
| target_profile | numeric | one target value per factor | client form |
| profile_voice_candidates + profile_similarities | records + numbers | configs ranked by distance in factor space | server/analysis.js |

## Transformations (process order)

| P | step | implementation |
| --- | --- | --- |
| 1 | `[tool_1 translate]` configs → speaker_embeddings | `toEmbedding()` server/voice/translate.js |
| 1 | `[model translate]~` embeddings + sentence → speech | `synthesizeSpeech()` server/voice/synthesize.js (prompt + validation via `callModel`) |
| 1 | `[tool_1 modify]` speech → voices | `applyVoiceModification()` server/voice/dsp.js |
| 1 | `[human select]` slider position | `VoiceCreation` view, slider + “Choose” (public/views/create.js) |
| 1 | `[tool_2 compose]` choice → voice_configs (loop) | `composeSliderChoice()` server/compose.js |
| 2/3 | `[human assign]` tags | `TaggingView` step 1 (public/views/tagging.js) |
| 2/3 | `[human evaluate]` others' tags | `TaggingView` step 2 (rate 1-5 / flag) |
| 2/3 | `[human assign]` more tags (tags_2) | `TaggingView` step 3 |
| 2/3 | `[tool_2 modify]` merge → tags (loop) | `mergeTags()` server/tags.js |
| 4 | `[human select]` attributes | `AttributesView` (public/views/attributes.js) |
| 5/6 | `[human evaluate]` ratings | `RatingView` (public/views/rating.js) |
| 5/6 | `[tool_2 compose]` aggregate | `aggregateRatings()` server/ratings.js |
| 7 | `[tool_3 extract]` factors | `extractFactors()` server/analysis.js |
| 8 | `[human select]` robot, `[tool_3 match]` | `MatchVisualView`, `matchByVisual()` |
| 9 | `[human specify]` target profile, `[tool_3 match]` | `MatchProfileView`, `matchByProfile()` |

## Open choices and defaults taken

- Provider: Claude Code CLI; swap by editing `callModel()` only.
- The model step cannot emit audio itself: the model plans the utterance (voice timbre choice, base
  pitch, pitch modulation, rate, phrasing, emphasis, pauses) from the embedding; the plan is rendered by
  macOS `say`, treated as the vocoder inside the same step.
- One model call per slider round (all slider positions batched in one prompt) to keep latency down;
  results cached by hash.
- Layout: tabbed single page, one tab per process, participant ID in the header.
- Persistence: JSON file. No auth.
