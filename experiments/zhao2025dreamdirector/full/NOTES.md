# Implementation notes — decisions the design did not determine

The design fixed the five processes, their steps, actors, representation names/roles/media and short content
descriptions. Everything below was my choice.

## Platform and libraries
- **Web app instead of iOS.** The design says `tool = iOS application`; the brief asked for a web app. Layout is tablet-like (fixed left rail, wide cards, large touch targets) to stay close to an iPad used by therapist and client together.
- **Stack:** Node 20, zero npm dependencies. Plain `node:http` server; single-page vanilla JS + CSS frontend; `node:test` for unit tests; a bash API walkthrough (`test/e2e.sh`) and a Playwright click-through (`test/ui.mjs`, Playwright not a project dependency).
- **Persistence:** one JSON file per session in `data/sessions/`; SVG images, audio recordings and books as files under `data/`. No accounts/auth (assumed single therapist on a local machine).
- **Routing:** hash URLs `#/s/<session>/<process>` so a session can be reopened/revisited.

## Models
- **Provider:** every model step calls `callModel()` (`server/provider.js`) → `claude -p --output-format json --json-schema … --tools "" --no-session-persistence --system-prompt …`, with `CLAUDECODE` removed. Structured output via `--json-schema`; fallback parses the first `{…}` in `result`.
- **model_1 vs model_2** are separate configurations (`MODEL_1`, `MODEL_2` env, separate system prompts, separate timeouts 3/5 min).
- **Text-to-image stand-in:** no image API was available, so `model_2` asks Claude to draw a self-contained 768×768 SVG plus a one-sentence caption. SVGs are sanitised (scripts, event handlers, foreignObject, external hrefs removed) and served through `<img>`. Each of the 4 candidates gets a "candidate n / random seed" hint for variety.
- **Captions as the model's view of images:** process 3's `[model_1 modify]` and process 4's meditation step receive the images as their captions (the language model cannot see the SVG pixels cheaply). This is a lossy substitute for passing images to a multimodal model.
- **Mock mode** (`MOCK_MODELS=1`) fills each schema with placeholder text, for demos and tests.
- **Prompts** (all in `server/operations.js`, one per operation): a shared therapy system prompt (gentle, non-judgemental, no diagnosis, no added frightening detail, second person for narratives). Specific choices: condensed scene 3–6 sentences, present tense; 5–12 elements typed person/place/object/event/feeling; suggestions split into 4–6 positive *words* and 4–8 *alternative elements* each with the element it `replaces`; positive ending 120–220 words, keeps the beginning recognisable, "no threat may remain unresolved"; image prompt 40–90 words with subject/setting/composition/lighting/palette/mood, no text; meditation 300–450 words with a fixed arc (settle/breathe → enter dream → move through changes → rest in image → return to room) and "(pause)" markers; picture book omits breathing/return parts, 4–7 scenes with ≤6-word titles and 1–3 sentences; illustration prompts repeat character descriptions for visual consistency.
- **Prompt inputs** are restricted to the representations in the preceding state, e.g. the meditation prompt gets dream_scene, initial_emotions, reprocess_instruction, reprocessed_ending and the chosen image (caption) — not associations or triggers.

## Data formats
- `dream_elements`: `{id, kind, text}`; `positive_suggestions`: `{id, kind: word|alternative, text, replaces}`; selections store ids and are validated to refer into their collection.
- `initial_emotions` / `review_emotions`: ids from a fixed 21-emotion set (11 negative, 1 neutral, 9 positive) in `server/emotions.js`; validated server-side.
- `image_prompt`: list of versions `{version, text, feedback}`; `dream_images`: list of rounds `{round, promptVersion, feedback, images[4]}` — all rounds are kept (the loop's earlier versions).
- `text_review`: `{approved, comment, reviewedAt}`; `spoken_meditation`: `{file, mime, recordedAt}`.
- `picture_book`: a standalone HTML file with base64-embedded SVGs (`data/books/`), so it can be saved/shared and revisited offline.
- Validation on generative outputs: length bounds per field, 4 images per round, scenes 4–7, exactly one illustration prompt per scene, SVG must parse to `<svg>…</svg>`.

## Interaction details
- Each step is a card with an actor badge (Therapist / Client / Language model / Image model / App); cards are locked until their inputs exist; processes in the left rail unlock when the previous one completes (process 3 and 4 both unlock after the first images).
- Process 1: one button "Condense & extract elements" runs `modify` then `extract` back to back. Client selections (chips, emotions) save on tap; therapist text fields have explicit Save buttons.
- Process 2: suggestions are triggered by a button; after the therapist writes the intended changes, one button chains ending → image prompt → 4 images (the description says model_1 "develops… and prepares… which model_2 uses"). Each generative output has its own regenerate button.
- Images are generated in the background; tiles show "Painting…" and fill in as each finishes (the client polls every 2.5 s).
- Process 3: feedback box + "Revise prompt & regenerate" / "Refine again"; prompt version history and all image rounds are shown. The loop ends when the therapist clicks "Client is satisfied →".
- Process 4: client picks an image from any round (re-picking after a meditation exists asks for confirmation and clears the script/review/recording). Therapist review = "positive and suitable" checkbox + notes; the meditation and the review-emotions steps are unlocked only once approved. If not approved, the therapist uses "Rewrite meditation" (the design has no model revise step here, so no feedback is passed to the model).
- `[human_1 generate] spoken_meditation`: a dark full-screen meditation view shows the chosen image beside the script as a teleprompter; an optional Record button captures the therapist's reading via MediaRecorder and stores it with a playback control.
- Process 5 trigger ("after the therapeutic session"): a "Create picture book" button enabled once review emotions are saved; it runs decompose → expand → illustrate → compose in the background and shows scenes, prompts and illustrations as they arrive, then an "Open picture book" link.
- Re-running an upstream model step resets only directly dependent selections (re-condense clears elements/selection; re-suggest clears selected changes); other downstream results are kept, not invalidated.
- Styling: soft lavender palette, rounded cards, coloured chips for negative (red) and positive (green) emotions, serif type for narratives and the book.

## Did the design remind me of a published system?
The design clearly describes **imagery rehearsal therapy (IRT)** for nightmares — recall the nightmare, change it, rehearse the new version — augmented with generative AI. It reminded me of the general line of recent HCI research on generative AI for dreams and nightmare therapy, but I cannot name one specific published system with confidence and did not reproduce any particular paper's interface.

Choices that came from my general knowledge of IRT rather than from the design:
- keeping the beginning of the dream recognisable and steering toward a safe, empowering ending, and "no threat may remain unresolved" in the ending prompt;
- second-person, present-tense narration and the meditation's settle → enter → change → rest → return structure with pauses;
- mentioning frightening parts only briefly in the meditation;
- the split of suggestions into positive "words" vs "alternative elements" that *replace* an original element (the design said "positive words and alternative dream elements"; the `replaces` link is mine);
- the emotion list (common nightmare-related emotions plus positive targets) and the grouping by valence.
