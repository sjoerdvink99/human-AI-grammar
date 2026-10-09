# PLAN — System X (citizen co-creation of urban proposals)

The design has no references and no images. The repository was empty, so I proposed a minimal stack and went ahead with it (this run does not wait for confirmation).

## Stack (recommended default, taken)
- **Backend:** Node 20 + Express (`server/`). Multer handles photo upload. Sharp handles image compositing and seed images.
- **Frontend:** a mobile-first, single-page vanilla JS app (`public/`). It has no build step and works as a wizard on a phone-sized viewport.
- **Model provider:** a single function, `callModel()` in `server/model.js`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Images are passed as file paths, and the CLI may use only its `Read` tool to view them.
- **Persistence:** a JSON file store (`data/db.json`) plus image files in `data/images/`. Seeded community ideas are generated at first start.
- **Image editing ("model modify"):** no image-generation API is available. The model returns validated JSON containing SVG drawing primitives for the marked region, and Sharp rasterises them and composites them onto the photo, which produces a real PNG `proposal_n`. All of this sits behind `modifyImage()`, so a real inpainting model can replace it later.

## Representations
| id | type | contents | file |
|---|---|---|---|
| project_brief | `string` | the participation project's requirements/goals (preset projects + editable) | `server/projects.js`, `public/app.js` state.project_brief |
| site_photo | PNG file + url | uploaded photo of the location (normalized to max 1024px) | `server/routes.js` `/api/photo` |
| challenges | `{id,label,category}[]` | category ∈ fixed set (CHALLENGE_CATEGORIES) | `server/schemas.js` |
| challenge_ratings | `{challenge_id,label,rating 1–5}[]` | relevance ratings by citizen | `public/app.js` |
| edit_region | `{x,y,w,h}` normalized 0–1 | rectangle drawn on the photo | `public/app.js` canvas |
| edit_prompt | `string` | desired change | `public/app.js` |
| proposal | versioned PNG list | proposal_1, proposal_2, … (history kept) | `data/images`, state.proposals |
| feedback_indicators | `{dimension,level,reason}[]` | dimension ∈ {city_requirements,feasibility,cost,climate_impact}, level ∈ {good,medium,poor} | `server/schemas.js` |
| improvement_suggestions | `string[]` (1–4) | suggestions | `server/schemas.js` |
| revision | `string` | further change request | `public/app.js` |
| submission | record `{id,title,description,project_id,image,challenge_ratings,feedback_indicators,created_at,author}` | | `data/db.json` |
| community_ideas | submissions by others | | `data/db.json` |
| need_categories | `{idea_id → need}` need ∈ fixed set (NEED_CATEGORIES) | | `server/schemas.js` |
| selected_idea | one community idea, versions kept when edited | | `public/app.js` |
| reaction | `"like"` / none | | `data/db.json` likes |
| comment | `{author,text,created_at}` | | `data/db.json` comments |

## Transformations
| process | actor op | function / component | file |
|---|---|---|---|
| P1 | model extract | `extractChallenges()` | server/operations.js |
| P1 | human evaluate | star ratings in the "Challenges" step | public/app.js `renderChallenges` |
| P1 | human select | rectangle drawn on the photo | public/app.js `renderRegion` |
| P1 | human specify | edit prompt field | public/app.js `renderRegion` |
| P1/P2 | model modify ~ | `modifyProposal()` → `modifyImage()` | server/operations.js |
| P1/P2 | model evaluate | `evaluateProposal()` | server/operations.js |
| P1/P2 | model generate ~ | `suggestImprovements()` | server/operations.js |
| P2 | human specify | revision field ("Refine again") | public/app.js `renderProposal` |
| P2 | human select (loop) | pick a suggestion / choose a version to keep (closes the round) | public/app.js `renderProposal` |
| P3 | human specify | submit form (title, description) | public/app.js `renderSubmit`, POST /api/submissions |
| P4 | model assign | `assignNeeds()` | server/operations.js |
| P4 | human select | grouped gallery | public/app.js `renderCommunity` |
| P5 | human evaluate | like button | POST /api/ideas/:id/like |
| P6 | human evaluate | comment form | POST /api/ideas/:id/comments |
| P7 | human modify | simple draw/annotate editor on the idea image, saved as new version | public/app.js `renderEditIdea`, POST /api/ideas/:id/versions |

## Open choices (defaults taken)
- The Develop process is triggered by a photo upload with a project chosen. A sample photo is offered for testing.
- Model calls are separated per operation, as the design shows: extract, modify, evaluate and generate are each their own call with their own prompt.
- The community is clustered on server request each time the Community tab opens. Results are cached until the set of ideas changes.
- Process 7 is unspecified in the design ("The prototype does not specify how this editing operation is implemented"). I implemented it as a human freehand/sticker editor with no model step, since adding one would add a step that is not in the design.
