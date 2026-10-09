# NOTES — decisions the design did not determine

The design (`design.json`) fixes:

- 7 processes, their representations (id, role, medium), and their transformations (actor, operation);
- what each actor is (model_1 VLM, model_2 audio-LM, model_3 multimodal LM, model_4 LM, tool_1…tool_6);
- the triggers in each process description.

It has no references and no images. Everything below is my own choice.

## Stack and libraries

| Decision | Choice |
| --- | --- |
| Backend | Node 20 + Express 5, plain ESM JavaScript, no build step. Express is the only runtime dependency. |
| Frontend | Static HTML + vanilla ES modules. No framework, to keep the accessibility markup explicit and the app runnable without a build. |
| Persistence | JSON files in `data/`: `recipes/<id>/{video.*, state.json, recipe_knowledge.json, keyframes/, spectrograms/}` and `sessions/<id>.json`. Session objects are cached in memory so concurrent steps (monitoring and questions) mutate one object. |
| Tests | `node --test` for the deterministic tools: caption parsing, sentence segmentation, recipe compose, memory compose and match, grounded-prompt compose, playback parsing. `node --check` stands in for a type checker. |
| Verification | Headless Chrome via Playwright (outside the repo). It covered the Prepare pipeline and a cook session with typed input: ask, follow-up, recall, clip, playback. |

## Model provider (all model_* steps)

- **One function.** `callModel({role, system, prompt, images, schema})` in `server/llm.js`. It spawns `claude -p --output-format json --model <alias> --system-prompt … --setting-sources "" --strict-mcp-config`, with `CLAUDECODE` deleted from the environment and the prompt passed on stdin.
- **Structured outputs.** Record outputs (alignment, event, followup_event, clip_selection, batch descriptions) use `--json-schema` and read `structured_output`. The code then validates them: enums are clamped, step indices are checked against the recipe, confidence is clamped, and `should_alert` is forced false unless the status is missed or wrong and confidence ≥ 0.6.
- **Image inputs.** The CLI's `--output-format json` mode cannot take inline image blocks; stream-json input requires stream-json output. So images are written to disk and the model is given the `Read` tool restricted to `data/` (`--tools Read --add-dir data`), with the paths listed in the prompt.
- **Model per role.** model_1/model_2 = `sonnet` (offline, quality); model_3/model_4 = `haiku` (live, latency). Overridable with `MODEL_1..4`.
- **Serialization.** Concurrent `claude -p` processes hung in my environment (four in parallel never returned), so calls go through a queue with concurrency 1 (`MODEL_CONCURRENCY`). model_4 has priority over model_3, and model_3 over offline work. Timeouts are 60 s live and 180 s offline, with one retry on timeout.
- **Prompts.** One prompt per operation, in `server/models.js`. Every spoken output shares a style block: at most three short sentences, no reliance on sight, non-visual cues (sound, smell, touch, time), positions relative to the cook, no markdown.
  - The answer prompt tells the model to trust the cook's own sensory report over the camera when they conflict.
  - The alignment prompt only flags clear deviations.

## Process 1 — preprocessing

| Decision | Choice |
| --- | --- |
| Where tool_1/tool_2 run | In the browser. No ffmpeg or Python media libraries were available. Video decoding uses `<video>` + canvas; the audio track uses Web Audio `decodeAudioData` resampled to 16 kHz mono. |
| Transcript source | An uploaded caption file (VTT/SRT), with rolling duplicates removed. Without captions, transformers.js Whisper (`Xenova/whisper-base.en`) runs in the browser, loaded from jsDelivr. This is an external download and the one CDN dependency. |
| Sentence segmentation | Word times are interpolated inside each cue. A sentence ends on `.?!`, or on a gap > 1.5 s, more than 20 s, or 45 words. |
| Keyframe selection (tool_2 "scene detection") | 3–6 frames are sampled per sentence span. The pick maximizes sharpness (Laplacian) minus 2 × motion (difference to neighbouring samples). Output is a 640 px JPEG. |
| model_1 batching | 6 keyframes per call. Each image is labelled `[image N]` and outputs are mapped back by N; the first version mapped by step index and got off-by-one errors. model_1 also lists ingredients, which are merged into `recipe_knowledge.ingredients`. |
| model_2 (audio-language model) | **Substitute.** Claude has no audio input. Each sentence's audio (≤ 15 s) is rendered as a spectrogram PNG, along with numeric features: mean and peak loudness, zero-crossing rate, spectral centroid, energy above 4 kHz, onsets per second. Claude interprets these with instructions about how sizzling, chopping and speech look in a spectrogram. This is the biggest fidelity gap; swap in a real audio-LM inside `model2_extractSound` / `callModel`. Videos without an audio track skip model_2. |
| recipe_knowledge format | `{title, duration, ingredients[], steps[{index,start,end,text,visual,sound,keyframe}], created}` |
| Human review of process 1 | None. The design has no human step there. The result is shown as a table (key frame, transcript, seen, heard) plus raw JSON. |

## Process 2 — monitoring

| Decision | Choice |
| --- | --- |
| Camera | `getUserMedia({facingMode: 'environment'})`, 768 px JPEG frames. There is a small preview for low-vision users. |
| Cadence | A new frame 2 s after the previous cycle started. Cycles never overlap, so the real rate is bounded by two to three model calls (about 6 s with haiku). |
| Two model_3 calls | extract (frame → text) and evaluate (text + recipe + last 6 memory entries → record) are separate prompts, one per operation as in the design. |
| Alignment record | `{step_index, status ∈ on_track/missed_step/wrong_action/not_cooking/unclear, deviation, should_alert, confidence}` |
| Alert suppression | The same `step:status` alert is not repeated within 45 s. This is a check in code, not a design step. |
| Alert delivery | Speech jumps the TTS queue. The status bar turns red and the log records it. The alert is not written to session memory, because in the design tool_6 compose comes before the alert. |
| Monitoring toggle | Key M. It starts automatically when the camera is available. |

## Processes 3–7 — interaction

| Decision | Choice |
| --- | --- |
| Speech in (tool_3) | Web Speech API `SpeechRecognition`, push-to-talk, with earcons when the mic opens and closes. Chrome sends the audio to Google's service. Typed fallback with a mode selector. |
| Speech out (tool_4) | `speechSynthesis`, preferring "natural/enhanced" voices, with a queue. It is cancelled when the user starts talking and by Esc. |
| How processes 5/6/7 are triggered | Separate buttons and keys (R, V, P), not an automatic intent router. Process 3 classifies only within its own event set, and adding a router step would change the design. |
| event categories | recipe_step, ingredient, doneness_check, sensory_description, technique, safety, other. Each has its own guidance block in the grounded prompt ("state-specific prompt"). |
| tool_6 match | Keyword overlap (stop words removed, crude suffix stemming) plus a recency bonus, top-k, always including the latest observations (3 for state-type events) and the last 4 conversation turns. Not embeddings. |
| Grounded prompt contents | Event + guidance, recipe steps near the current step or matching query keywords (≤ 12), current observation, retrieved history, the question. It is shown in the log under "Grounded prompt" for transparency. |
| Follow-up loop (process 4) | After an answer, Space means "follow up" and a "Done with answer" (D) button appears. followup_event ∈ more_detail / added_sensory_info / disagreement / new_question / acceptance. Acceptance ends the loop without a modify call. 60 s of inactivity also ends it. All answer versions are kept per thread and shown under "Earlier versions". |
| Recall (process 5) | Uses tool_6 match with k = 12 and the current session time, so the model can say "about 4 minutes ago". The recall answer is not stored back into memory; the design has no compose step there. |
| Clip selection | The model returns `step_index`/`end_step_index` (spans ≤ 6 steps) and a spoken reason. Indices are validated against the recipe; unknown → 422. The clip is cued immediately and plays after the announcement, so speech and video audio don't overlap. Playback stops automatically at the segment end. |
| Playback commands (process 7) | Deterministic keyword parser: play/resume, pause/wait, stop, replay/again, back (−5 s), slower, faster. playback_state ∈ playing/paused/stopped. |

## Layout and styling

- Two tabs: **Cook** (default) and **Prepare a recipe video**.
- Dark, high-contrast theme. 20 px base font, large buttons with visible key hints, a thick focus ring.
- One status line (`role=status`, aria-live), which is also what gets spoken.
- Two cards: "Now" (camera preview, observation, current step, check) and "Recipe video" (clip player and state).
- A conversation/alert log (aria-live, newest first) and a collapsible recipe step list with the current step highlighted.

## Known limitations

- model_2 is a spectrogram-reading stand-in, not an audio model.
- Live latency is bounded by sequential CLI calls.
- Web Speech recognition needs Chrome or Edge.
- In-browser Whisper needs network access the first time.
- There is no authentication; this is meant for local use.

## Did the design remind me of a published system?

Yes. The combination of these elements strongly resembles a research prototype from the HCI/accessibility literature on AI cooking assistants for blind and low-vision people:

- offline video-recipe preprocessing into a structured representation (transcript, keyframe visual descriptions, sound descriptions);
- a first-person camera checked against the recipe every ~2 s for proactive error alerts;
- question answering that combines the user's own non-visual perceptions with camera context;
- session-memory recall;
- voice-controlled playback of sentence-level video segments.

I believe it is a CHI-venue system of roughly 2024–2025 that combines a vision-language "visual analysis agent" with an interactive LLM. I do not remember its name with confidence, so I won't guess one.

Choices influenced by that general knowledge rather than by the design:

- **Treating the user's sensory reports as primary evidence.** The answer prompt says to trust the cook's non-visual report over the camera, and the event taxonomy has a `sensory_description` type. The design only says "spoken non-visual perceptions", so that emphasis came partly from my recollection of this line of work.
- **Running the monitoring agent continuously but alerting sparingly.** The confidence threshold and repeat suppression reflect a concern known from such systems: too many proactive interruptions are a problem. The design does not mention it.
- **Spoken-output style.** No visual-only references, non-visual cues, and positions relative to the cook. This draws on general accessibility guidance for describing scenes to blind users, not on the design.
- **Event categories.** The specific request types (doneness check, ingredient, step, technique, safety) are my own taxonomy, informed by what cooking-assistance studies commonly report blind cooks ask about. The design only says "identify the request type".

Everything else came from the design text or from practical constraints of this environment: no ffmpeg, no audio model, concurrent CLI hangs. That includes the 2-second cadence, the sentence-level segments, the separate model roles, the JSON recipe, the session memory, and the play/pause commands.
