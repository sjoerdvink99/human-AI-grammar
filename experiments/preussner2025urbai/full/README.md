# CityCanvas — System X

![Screenshot of the rebuilt app](screenshot.webp)

CityCanvas is a mobile co-creative web app for citizens. You photograph an urban space, and AI identifies challenges there. You rate those challenges, mark an area of the photo and describe a change, and generative AI visualises it. The AI then assesses the proposal for city requirements, feasibility, cost and climate impact, and suggests improvements. You can refine the proposal in rounds and submit it. Submitted ideas go to a community space where AI groups them by common need, and neighbours can like, comment on and edit them.

The app is built from [`design.json`](design.json). See [PLAN.md](PLAN.md) for the plan and [NOTES.md](NOTES.md) for the decisions the design left open.

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT to change)
npm test             # validation unit tests
npm run check        # syntax check
```

Requirements: Node 20+ and a logged-in `claude` CLI on the PATH. Every model step runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. The provider sits behind `callModel()` in `server/model.js`. Optional environment variables: `MODEL_NAME`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `DATA_DIR`.

Data is stored in `data/db.json` and `data/images/`. Eight example community ideas are seeded on first start. Open the app in a phone-sized window, or in the browser's device emulation.

## Design → code

| Process | Transformation | Code |
|---|---|---|
| 1 Develop | `[model extract]` brief + photo → challenges* | `extractChallenges()` `server/operations.js`; `POST /api/challenges` |
| 1 | `[human evaluate]` → challenge_ratings* | star ratings, `renderChallenges()` `public/app.js` |
| 1 | `[human select]` → edit_region | rectangle drag on the photo, `renderRegion()` |
| 1 | `[human specify]` → edit_prompt | "Your idea" field, `renderRegion()` |
| 1, 2 | `[model modify]~` → proposal_n | `modifyProposal()`/`modifyImage()` `server/operations.js` (model draws SVG shapes, `compositeDrawing()` in `server/images.js` rasterises them onto the photo); `POST /api/proposals` |
| 1, 2 | `[model evaluate]` → feedback_indicators_n* | `evaluateProposal()`; `POST /api/evaluate` |
| 1, 2 | `[model generate]~` → improvement_suggestions_n* | `suggestImprovements()`; `POST /api/suggestions` |
| 2 Refine | `[human specify]` → revision_n | "Refine your idea" field + suggestion buttons, `renderProposal()` |
| 2 | `[human select]` (loop back) | version strip: pick which version to continue from; "Refine again" starts the next round (`developRound()`) |
| 3 Submit | `[human specify]` → submission | `renderSubmit()`; `POST /api/submissions` |
| 4 Explore | `[model assign]` → need_categories* | `assignNeeds()`; `POST /api/ideas/cluster` |
| 4 | `[human select]` → selected_idea | idea cards grouped by need, `drawCommunity()` / `openIdea()` |
| 5 React | `[human evaluate]` → reaction | Support (like) button; `POST /api/ideas/:id/like` |
| 6 Comment | `[human evaluate]` → comment | discussion form; `POST /api/ideas/:id/comments` |
| 7 Edit | `[human modify]` selected_idea_1 → _2 | brush/sticker editor `drawEditor()`; `POST /api/ideas/:id/versions` (earlier versions kept) |

Model outputs are checked in `server/schemas.js`. The checks enforce the fixed category sets, all four feedback dimensions, between one and four suggestions, and whitelisted SVG primitives.
