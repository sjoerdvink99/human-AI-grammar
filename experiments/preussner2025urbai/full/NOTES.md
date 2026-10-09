# NOTES — decisions the design did not determine

## Stack and libraries
- **Backend:** Node 20 with Express 5. Multer handles uploads and Sharp handles image normalisation, cropping, compositing and SVG rasterising.
- **Frontend:** plain ES-module JavaScript with no framework and no build step. All rendering is string templates with HTML escaping.
- **Persistence:** a single JSON file (`data/db.json`) and PNG files in `data/images/`. There are no accounts. A random id plus a display name are kept in `localStorage`.
- **Tests:** `node:test` unit tests for output validation. There are no UI tests.

## Model provider and prompts
- **Provider:** every model step goes through `callModel({system, prompt, images})` in `server/model.js`. It spawns `claude -p <prompt> --output-format json` with `CLAUDECODE` removed, reads `result`, and extracts JSON from it.
- **Images:** the model sees images through the CLI's `Read` tool (`--allowedTools Read --add-dir data`). The prompt lists absolute image paths for the model to read first.
- **One prompt per operation,** each built only from the state that precedes it:
  - **extract:** brief + photo → 3–6 challenges.
  - **modify:** brief + ratings + photo + region crop + instruction → SVG shapes.
  - **evaluate:** brief + ratings + proposal image → 4 levelled indicators with reasons.
  - **generate:** brief + ratings + proposal + indicators → 2–4 edit-style suggestions.
  - **assign:** idea titles, descriptions and captions → one need per idea.
- **Personas:** each operation has its own system persona (analyst, image editor, municipal reviewer, co-design assistant, clustering assistant). These stand in for the design's distinct model roles.
- **Assign is text-only.** The `assign` step uses each idea's title, description and caption, not its pixels. Clustering the whole gallery by image would mean one slow call per image.

## Generative image editing (the biggest substitution)
- **Why:** no image-generation or inpainting model is available through the Claude CLI.
- **How:** `[model modify]~` is realised as follows. The model views the photo and the crop of the marked region, then returns JSON with up to 400 SVG primitives in region coordinates and a caption. The server whitelists element types and attributes, rasterises the shapes with Sharp, and composites them onto the photo to produce a new PNG.
- **Result:** the output is stylised vector art over a photo, not a photorealistic edit.
- **Refine rounds** (process 2) have no region in their state, so the model may draw anywhere on the whole current proposal.
- **Swapping it out:** a real inpainting model would replace `modifyImage()` in `server/operations.js`.

## Data formats
- **challenges:** `{id, label, category, description}`. The category comes from a fixed set of 12 (`CHALLENGE_CATEGORIES`), and unknown values map to `other`.
- **challenge_ratings:** `{challenge_id, label, rating 1–5}`. At least one rating is required to continue, and unrated challenges are left out.
- **edit_region:** a normalised rectangle `{x, y, w, h}`. It must be larger than 2% of the image on each side.
- **feedback_indicators:** exactly four entries, one each for `city_requirements`, `feasibility`, `cost` and `climate_impact`.
  - Each has a level from `good | medium | poor` and a one-sentence reason.
  - For cost, "good" means cheap.
- **improvement_suggestions:** 1–4 strings, phrased as edit instructions so they can become the next revision directly.
- **submission:** `{id, title, description, author, author_id, project_id, caption, challenge_ratings, feedback_indicators, versions[], likes[], comments[], created_at}`.
- **need_categories:** one value per idea from a fixed set of 9 (seating, greenery, shade, play, safe_mobility, lighting, water, culture_and_gathering, other).
- **reaction:** a like that toggles per viewer id.
- **comment:** `{author, text, created_at}`.
- **selected_idea versions:** a list of `{image_id, author, note, created_at}`. Every earlier version is kept.

## Project brief
- Three preset participation projects with example requirements (`server/projects.js`). The brief text is editable, so any project can be entered.

## Layout and styling
- A single mobile column (max 430 px, centred on desktop) with a green top bar and a two-tab bottom nav (Create / Community).
- The Create flow is a five-step wizard with a progress bar: project & photo → rate challenges → mark area & describe → proposal → submit.
- Challenges are rated with 1–5 stars.
- The edit region is drawn by dragging a rectangle with pointer events (works with touch). Everything outside it is darkened.
- Feedback indicators are a 2×2 grid of traffic-light cards.
- Suggestions are tappable cards that pre-fill the revision field.
- A version strip shows the original photo plus v1…vn.
- The community view has filter chips per need and grouped two-column card grids. Your own submission has a green border and is labelled "Your idea".
- The idea detail page has the image, a version strip, a Support button, an "Edit idea" button and a discussion thread.

## Interaction details
- **Process 1 trigger:** the "Identify challenges" button, once a brief and a photo exist. Photos can come from the camera or a file, or the user can pick a generated sample photo.
- **Running a round:** one "Visualise my idea" click runs modify → evaluate → generate in sequence, with a progress message for each step.
- **Failures:** if evaluate or generate fails, the proposal is kept and an "Assess this version" button appears.
- **`~` handling:**
  - spinners with step messages;
  - output validation, with an error banner on failure;
  - "Regenerate vN", which re-runs the same modify step as a new version, keeping the old one;
  - "Other suggestions", which regenerates the suggestions;
  - "Re-analyse", which regenerates the challenges.
- **Process 2 loop:** "Refine again" runs another modify → evaluate → generate round on the current version. The human `select` that closes the loop is the version strip (choose which version to continue from or submit) together with picking a suggestion. The loop ends when the user presses "Submit this idea".
- **Submit:** the description is prefilled from the chain of instructions. Title, description and name are required. Submitting the currently selected version is how proposal → submission works.
- **Clustering trigger:** `[model assign]` runs when the Community tab opens. The result is cached server-side and keyed by the set of idea ids, so it re-runs only when ideas change. While it runs, the ungrouped gallery is shown.
- **Process 7:** the design leaves editing open. I made it a human-only editor with a brush in six colours, eight emoji stickers and undo. It saves a new version credited to the editor, with an optional note. No model is involved, because the design has none there.
- **Seed data:** eight seeded community ideas are synthetic SVG street scenes, so the community has content on first run.

## Not reached / limitations
- Every transformation has an endpoint, and each was exercised end-to-end against the real CLI through the HTTP API: extract, modify (region and full image), evaluate, generate, submit, assign, like, comment, version.
- The browser UI was syntax-checked but not driven with a browser automation tool.
- Model calls take about 5–30 s each through the CLI.

## Did the design remind me of a published system?
Not of one I can identify with confidence. "Citizen participation + generative AI image editing of a photo of a street + feasibility/cost/climate feedback + community likes/comments" resembles a family of HCI research prototypes on AI-supported participatory urban planning. These are mobile apps where citizens photograph a site and visualise changes with inpainting. I could not name a specific paper and did not try to reproduce one. The general genre gave me three choices, though none came from a specific system:
- **Traffic-light indicators:** showing the four assessments as good/medium/poor cards. The design says only "ratings".
- **Inpainting framing:** treating `model modify` as editing a marked region, which the design's `edit_region` already implies.
- **Need categories:** the specific set (seating, greenery, shade, play…). The design names only "seating or greenery" as examples; I extended it from general urban-planning knowledge.

Everything else came from the design or from my own defaults.
