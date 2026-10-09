# NOTES — decisions the design did not determine

The design gives only the seven expressions. It has no goal, description, representation descriptions, references, or images,
so nearly everything beyond the step structure is my choice.

## Domain and meaning of identifiers
- **Domain**: participatory urban design / public-space co-design. I inferred this from `project_brief`, `site_photo`, `challenges`, `proposal`, `submission`, `community_ideas`, and `need_categories`.
- **project_brief**: free text written by whoever creates the project. **site_photo**: an uploaded image, resized to at most 1024 px wide and stored as PNG.
- **challenges** (label categorical*): drawn from a fixed list of 14 public-space problems (`CHALLENGE_CATEGORIES`), each with a one-sentence note on where it shows. Validated in code: unknown categories and duplicates are dropped, and the list is capped at 8.
- **challenge_ratings** (evaluation numeric*): an integer 0–5 "importance" per challenge, clamped on the server.
- **edit_region** (selection spatial): one axis-aligned rectangle in fractional image coordinates. No polygons or brush masks.
- **proposal** (artifact visual): a PNG, plus the SVG overlay and a one-sentence summary from the model. Versions are numbered 1..n, and each records `baseVersion` and its instruction.
- **feedback_indicators** (evaluation categorical*): six fixed indicators (Greenery, Safety, Accessibility, Social use, Feasibility, Fit with brief). Each gets a level from {improves, neutral, worsens, not applicable} and a reason. Validation requires all six.
- **improvement_suggestions** (artifact language*): 3–5 imperative sentences, written so each can be used directly as a revision instruction.
- **submission** (artifact record): {title, description, author, proposal image/version, summary, challenge ratings, indicators, projectId}.
- **community_ideas**: all submissions for the same project. No seeded ideas.
- **need_categories**: 1–3 per idea from a fixed set of 7 (`NEED_CATEGORIES`).
- **reaction**: one of support / love / unsure / oppose. One reaction per browser (`clientId` in localStorage); clicking it again removes it.
- **comment**: free text with an optional name.
- **selected_idea_2**: a remix, stored as a new *version* of the same idea (so the identity is kept, following the grammar's versioning), with author and note.

## Interpretation of steps and triggers
- **P1 model modify with only the Claude CLI**: Claude cannot output pixels. It reads the image with the `Read` tool and returns an SVG overlay that depicts the change. `sharp` clips the overlay to the edit region and composites it onto the base image to make the proposal PNG. The model output is validated: it is sanitised (scripts, event handlers, and external hrefs are stripped) and must rasterise, otherwise there is one retry with the error. An inpainting model can replace `modifyImage()`.
- **P2 revision** has no region in the design, so it applies to the whole image, using the working proposal version as the base.
- **P1.5 → P1.6 → P1.7 chaining**: after any modify, the client automatically runs evaluate and then suggestions. They are separate requests so each stage has its own loading state.
- **P2.5 human select (loop closer)**: I read it as choosing which proposal version to continue from. The version strip under the image is clickable, and the newest version is selected by default after each round. All earlier versions are kept.
- **Process 1 restart** (the connection "process 1 continues from process 2"): the "Start a new edit from the site photo" button. It adds a new version based on the site photo and keeps the existing ones.
- **`~` handling**: loading overlays and spinners, a "Regenerate this version" button for modify, "Other suggestions" to regenerate suggestions, and "Find challenges again". Every model output is validated, with one automatic retry that feeds back the validation error.
- **P4 model assign trigger**: runs right after each submission. It categorises the new submission and any idea that still lacks categories. Ideas that already have categories are not re-categorised, which keeps cost down.
- **Ordering enforced in the UI**: the edit card is locked until ratings are saved, and the Submit tab is locked until a proposal exists.
- Processes 5, 6, and 7 are independent actions inside the same idea detail dialog.

## Model prompts
- One prompt per operation in `server/model.js`: extract, modify, evaluate, generate (suggestions), assign. Each prompt includes only the representations in the preceding state: brief, ratings, image path, and, for suggestions, the indicators. Each asks for JSON only, in a given format, and lists the allowed categories verbatim.
- The modify prompt asks for an "architectural-visualisation sketch" that respects perspective, with opaque fills and the rest left transparent, and no text, images, or scripts.
- The assign prompt includes idea titles, descriptions, and summaries, plus image paths the model may read.
- CLI call: `claude -p <prompt> --output-format json`, with `--allowedTools Read --add-dir <images dir>` when images are involved. The `.result` field is taken from the JSON output. There is a 4-minute timeout.

## Stack, data, layout, styling
- Node 20, Express 5, multer (uploads), sharp (resize, SVG rasterising, compositing). Vanilla JS frontend with no build step. `node --test` for tests.
- Persistence in a single JSON file plus PNG files in `data/`. No auth: names are free text.
- Demo project: a programmatically drawn street corner (buildings, a parking strip with six cars, a zebra crossing) and a brief about replacing parking with a place to stay. This lets the app run without uploads.
- Layout: a top bar with a project picker, "+ New project", and three tabs (1 · Design, 2 · Submit, 3 · Community).
  - The Design tab has a large sticky image on the left with the version strip below it, and a 400 px step panel on the right (brief, A challenges, B propose, C feedback, D refine).
  - The community gallery is a card grid with need-category filter chips that show counts. Opening an idea shows a modal with the image, version history, remix tools, indicators, reactions, and comments.
- Styling: a light, warm-grey background, a green accent, and indicator levels coloured green (improves), grey (neutral or not applicable), and red (worsens). The dots in the version strip summarise each version's indicators.
- Remix tools: freehand pen (colour and size), text labels, and undo. The image is flattened client-side to a PNG.

## Verification
- `npm test`: validator tests plus an end-to-end API test of all seven processes with a stubbed model (7/7 pass).
- A live run against the Claude CLI exercised extract, modify (region and revision), evaluate, suggestions, submit, and assign. Each model step took about 8–40 s.
- A headless-browser walkthrough of the UI covered extract → rate → drag region → generate → feedback → suggestion → submit → gallery → react → comment → remix, with no console errors.

## Did the design remind me of a published system?
Yes, loosely. A site photo, a model-identified set of urban "challenges", region-based AI image editing of a street scene, AI feedback against
indicators, and then a community gallery with reactions and comments resemble recent HCI work on **generative-AI-supported participatory urban
design / civic engagement**. That includes systems where residents edit street photos with text-to-image inpainting to express visions for their
neighbourhood and share them with others. I don't remember one specific system name and paper well enough to cite it, so I did not knowingly copy any
particular system.

Choices that came from that general background knowledge rather than from the design:
- Framing the whole app as resident participation in a municipal public-space project, and the content of the demo brief (removing parking, child safety, deliveries).
- The concrete challenge vocabulary (greenery, shade, seating, crossings, car dominance, …) and the six feedback indicators (greenery, safety, accessibility, social use, feasibility, fit with brief).
- The need-category set (nature, mobility and safety, rest and social, play, accessibility, climate and water, culture and identity).
- Treating the edit as inpainting inside a marked region of the photo. Because of the CLI constraint, I implemented it as an SVG overlay.
- Social reactions with a "support / oppose" style, as in civic-participation platforms.
