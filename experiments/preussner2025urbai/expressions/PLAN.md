# PLAN — "System X"

The design has no goal, no descriptions, no representation descriptions, no references, and no images.
From the identifiers I read it as a **participatory design tool for public space**. A project
(a brief plus a photo of the site) is shown to residents. A model pulls the site's challenges out of the photo.
Residents rate how much each challenge matters to them, mark a region on the photo, and describe a change.
A model edits the photo into a *proposal*. Another model step judges the proposal against fixed indicators and
suggests improvements. Residents revise in rounds, submit the proposal, and then browse a community gallery
grouped by need category, where they can react, comment, and remix ideas.

## Stack (repo was empty)
- Node 20 + Express backend (ESM JavaScript), static vanilla-JS frontend (no build step), `sharp` for image compositing.
- Persistence: a JSON file (`data/db.json`) plus image files under `data/images/`.
- Model provider: a single function `callModel()` in `server/model.js` that shells out to `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment. When a prompt involves images, it passes their file paths and allows the `Read` tool.
- Image editing (`[model modify]~`): the Claude CLI cannot output pixels, so the model returns an **SVG overlay** that
  depicts the change. `sharp` composites it onto the base image, clipped to the selected region, and writes a PNG proposal.
  The whole step sits behind `modifyImage()` in `server/model.js`, so an inpainting model can replace it.
- Tests: `node --test` on the validators and pure logic. The model is stubbed in tests.

## Representations
| identifier | type | contents | file |
|---|---|---|---|
| project_brief | instruction language | brief text from the project owner | server/store.js (project.brief) |
| site_photo | artifact visual | PNG/JPEG of the site | data/images, project.sitePhoto |
| challenges | label categorical * | values from the fixed set CHALLENGE_CATEGORIES, each with a short note on where it shows | server/schemas.js |
| challenge_ratings | evaluation numeric * | 0–5 importance per challenge | session.challengeRatings |
| edit_region | selection spatial | rectangle {x,y,w,h} as fractions of the image | session.editRegion |
| edit_prompt | instruction language | text | session.editPrompt |
| proposal (v1..n) | artifact visual | PNG + the overlay SVG that produced it | session.proposals[] |
| feedback_indicators | evaluation categorical * | one level per INDICATOR (greenery, safety, accessibility, social use, feasibility, brief fit): improves / neutral / worsens / n.a., plus a reason | server/schemas.js |
| improvement_suggestions | artifact language * | 3–5 short suggestions | session.proposals[i].suggestions |
| revision | instruction language | text | request body |
| submission | artifact record | {title, description, author, proposalImage, ratings, indicators, projectId} | db.submissions |
| community_ideas | artifact visual * | all submissions for the project | db.submissions |
| need_categories | label categorical * | values from the fixed set NEED_CATEGORIES, per idea | submission.needCategories |
| selected_idea | artifact visual | the idea open in the detail view; v2 = remix | UI state / db |
| reaction | evaluation categorical | one of 👍 support, ❤️ love, 🤔 unsure, 👎 oppose | submission.reactions |
| comment | evaluation language | text | submission.comments |

## Transformations
| # | actor op | implementation | file |
|---|---|---|---|
| P1.1 | model extract | `extractChallenges(brief, photo)` | server/model.js, POST /api/sessions/:id/challenges |
| P1.2 | human evaluate | star-rating (0–5) controls per challenge | public/app.js `renderChallenges` |
| P1.3 | human select | drag a rectangle on the photo | public/app.js `RegionSelector` |
| P1.4 | human specify | edit prompt textarea | public/app.js |
| P1.5 | model modify ~ | `modifyImage(base, region, prompt, brief)` → SVG → sharp composite | server/model.js, server/image.js |
| P1.6 | model evaluate | `evaluateProposal(brief, ratings, proposal)` | server/model.js |
| P1.7 | model generate ~ | `suggestImprovements(brief, ratings, proposal, indicators)` | server/model.js |
| P2.1 | human specify | revision textarea (suggestion chips fill it) | public/app.js |
| P2.2–2.4 | model modify/evaluate/generate | same functions, whole-image region, base = current proposal | server/routes |
| P2.5 | human select | version strip: choose which proposal version to continue from (loop back) | public/app.js |
| P3.1 | human specify | submission form | public/app.js |
| P4.1 | model assign | `assignNeedCategories(submission, ideas)` runs automatically after each submission | server/model.js |
| P4.2 | human select | gallery filtered by need category → click an idea | public/app.js |
| P5.1 | human evaluate | reaction buttons | public/app.js |
| P6.1 | human evaluate | comment form | public/app.js |
| P7.1 | human modify | draw-on-image remix canvas (pen, colours, text stamps) → saved as new idea version | public/app.js |

## Open choices and defaults taken
- Domain: urban public-space co-design (inferred from brief / site photo / challenges / community ideas).
- Provider: Claude CLI behind `callModel` (required). Image modification: SVG overlay composited by sharp.
- Persistence: JSON file. Layout: three tabs (1 Design, 2 Submit, 3 Community).
- Demo project seeded with a programmatically drawn street-scene photo, so the app runs without uploads. Users can create their own project with their own photo.
- No design changes proposed; every step maps to a UI control or a backend function.
