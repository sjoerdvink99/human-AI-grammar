# NOTES — decisions the design did not determine

The design gave nine expressions and nothing else: no name beyond "System X", no goal, no system or
process descriptions, no representation descriptions, no references, no images. Identifiers are opaque
(`r1` … `r24`). Almost everything about *what the system is for* is therefore my inference.

## Interpretation (the biggest decision)

- **Domain**: a collection of artworks/images that are *sonified*. Reasoning: process 1 turns a
  collection of image + text + record (r1–r3) into numbers (r4), then a model translates numbers into
  audio (r5), a tool modifies the audio (r6), a human selects, a tool composes back into the
  collection. Processes 2–6 label and rate *both* images and sounds with the same descriptor set,
  which reads like a cross-modal perception study; 7–9 retrieve items by example and by profile.
- **r1/r2/r3**: image, caption, metadata record (title, creator, year, medium, style, keywords).
- **r4**: six image measurements in 0..1 (brightness, saturation, warmth, contrast, complexity, hue).
- **r5 vs r6**: raw rendering vs finished clip (silence-trimmed, ≤20 s, low-passed, 0.3 s fades,
  peak-normalised to −1 dBFS).
- **r7**: `{itemId, soundId, decision: keep|discard}`; compose attaches kept sounds to items
  (`Item.soundIds`) and detaches discarded ones. The loop back to r1+r2+r3 is the "Generate another"
  / "Compose" cycle.
- **Processes 2/3** (assign → evaluate → assign → modify → loop): free-tag each target; review each
  distinct tag (keep / rename / drop + note) = r9/r11; the review is applied to make a draft (r8_2)
  the human adjusts; tool_2 normalises (lower-case, whitespace), de-duplicates, sorts and commits,
  clearing the review, which returns to r8_1 and starts a new round.
- **r12**: a seeded, editable vocabulary of 16 perceptual adjectives (bright, dark, warm, cold, …).
- **r13**: descriptors chosen from r8 ∪ r10 ∪ r12; the server rejects anything not in those sets.
- **r14/r16**: one rating session (rater name + item×descriptor 1–7 Likert cells; partial allowed).
- **r15/r17**: mean, sd (population), n per target×descriptor across all sessions; recomputed
  automatically on each submit (the compose step runs right after the evaluate step).
- **r18**: per-descriptor min/mean/max/sd of the r15 means (the "profile" of the collection).
- **Process 8 match**: weighted field similarity of r3 records (keywords Jaccard 0.35, style 0.2,
  medium 0.15, creator 0.1, year proximity over 100 years 0.1, title 0.1). r21 = that score.
- **Process 9**: r22 = target values on enabled descriptors (sliders 1–7, default to r18 mean, observed
  range shaded); r24 = coverage / (1 + RMS z-distance), z using r18 sd.
- Processes 3 and 6 work from r6 only, so sounds are shown without their source image or title
  (blind to the visual), and the r6 pool excludes sounds the curator discarded.
- r17 is produced but not used downstream, as in the design. Process 7 extracts from r15 (images)
  only, as in the design.

## Model step

- `[model translate]` must output audio, but only a text model is available. The model writes a
  symbolic **score** as JSON (tempo, key, scale, three timbres, duration, up to 200 notes, rationale);
  the same step renders it deterministically to WAV, so r5 is still audio. The score and rationale
  are kept and shown. This is the main place the implementation adds structure the design does not
  show.
- Provider: `claude -p --output-format json` via `spawn`, prompt on stdin, `CLAUDECODE` removed,
  `--append-system-prompt` for the role, 180 s timeout, all in `server/model.ts` `callModel()`.
- Prompt: built only from r2, r3, r4 (r1 is not sent as an image — the CLI path makes image input
  awkward; r4 carries its measured content). Includes a mapping hint (brightness → register/mode,
  warmth → timbre, saturation/contrast → dynamics/density, complexity → note activity).
- Validation: JSON extracted from fences/prose; numbers clamped (tempo 40–180, duration 4–20 s,
  pitch 24–108, vel 0–1), notes beyond the duration dropped, unknown timbres defaulted, < 4 usable
  notes rejected; one retry with a corrective suffix.
- `~` handling: per-item spinner ("Model composing…" / "Processing audio…"), error shown on the card,
  regeneration adds another candidate, nothing is attached until a human keeps it and composes.
  Batch sonify runs two items at a time.

## Stack and data

- React 18 + Vite + TypeScript frontend, Express 5 + `tsx` backend, `multer` for uploads; no UI
  library, hand-written CSS.
- tool_1 translate runs **in the browser** (canvas pixel statistics on a 96-px-wide copy) to avoid
  native image libraries; results are validated and stored server-side.
- Audio synthesis and WAV encoding are hand-written (22.05 kHz mono 16-bit).
- Persistence: one JSON file `data/db.json` + `data/files/`, written atomically. No auth, single
  user; "rater" is a free-text name.
- Seed data: eight procedurally drawn abstract SVG "artworks" with invented titles, fictional
  creators, captions and records, so every process can be tried immediately.

## Layout, styling, interaction

- One page, nine numbered tabs (one per process), hash-routed (`#1` … `#9`).
- Each step is a box headed by a coloured actor tag (human purple, model amber, tool green) and its
  identifiers (e.g. `r7 → r1+r2+r3`) for traceability.
- Tab 1: item cards in a responsive grid (image, record, caption, r4 bars, candidate clips with
  r6 player, collapsible r5 player, keep/discard). Upload form behind "+ Add item".
- Labelling: three-stage stepper; chip editors with autocomplete from labels already used; new labels
  in the reassign stage highlighted yellow.
- Descriptors: three columns (r8, r10, r12) of toggle pills with usage counts; selection shown as chips.
- Ratings: table targets × descriptors with 1–7 segmented buttons; aggregate shown as a blue heat
  table with n per cell and sd on hover.
- Profile: range plot (min–max line, mean dot) on the 1–7 axis, with a "ratings changed" badge
  when stale.
- Processes 8/9: two-column layout, query on the left, ranked list with score bars and per-field /
  per-descriptor detail on the right.

## Verification done

- `npm run typecheck`, `npm run build`, `npm test` (7 unit tests over all tools, score validation,
  rendering and audio processing) pass.
- API walk-through of all nine processes with curl, including a real Claude CLI call (~30 s).
- `SONIFY=1 npm run smoke` drove the built UI in headless Chromium through every tab, including a
  real sonification, keep + compose, labelling with a rename review, descriptor selection, a rating
  session, profile extraction and both match modes; no page or console errors. All transformations
  are reachable.

## Did the design remind me of a published system?

Not of a specific one with confidence. The shape (image → features → model → music, curate, then
semantic-differential ratings of images and sounds on shared descriptors, then retrieval by example and
by target profile) resembles a general family of **image sonification / cross-modal
correspondence research tools** (e.g. work on generating music for paintings for museum
accessibility, and crossmodal image–music perception studies), but I could not name the exact paper
and did not look it up.

Choices that came from that general background rather than from the design:
- Framing the items as **artworks** with art-catalogue metadata (creator, year, medium, style) and
  the seed collection of abstract paintings.
- Reading r4 as colour/brightness/complexity image features and the mapping hints in the prompt
  (brightness → register/major-minor, warmth → timbre), which are common sonification heuristics.
- Using **semantic-differential style adjectives** (bright/dark, warm/cold, calm/tense …) as the r12
  vocabulary and 1–7 Likert ratings for r14/r16.
- Treating r15 → r18 as a descriptor profile and process 9 as "find artworks by perceptual profile".
Everything else (record-similarity weights, label review actions, UI layout) is my own default.
