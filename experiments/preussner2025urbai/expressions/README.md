# System X — co-design a public space

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Residents look at a photo of a site, rate the challenges an AI finds there, mark an area,
and describe a change. An AI draws the change into the photo, judges the result, and suggests improvements. Residents refine
the proposal in rounds, submit it, and then react to, comment on, and remix each other's ideas in a community gallery that an AI sorts by need.

## Run

```bash
npm install
npm start            # http://localhost:3000 (PORT to change)
npm test             # validators + full API flow with a stubbed model
npm run check        # syntax check
```

Requires the Claude Code CLI (`claude`) on PATH. Every model step runs `claude -p … --output-format json` with `CLAUDECODE`
unset (`server/model.js → callModel`). To use another provider, call `setModelProvider(fn)`.
A demo project (a drawn street-corner "photo" plus a brief) is created on first start. Use **+ New project** to upload your own site photo.
Data lives in `data/` (`db.json` + `images/`).

## Design → code

| Process / step | Grammar | Code |
|---|---|---|
| P1.1 | `[model extract]` brief + site_photo → challenges* | `extractChallenges` (server/model.js), `POST /api/sessions/:id/challenges` |
| P1.2 | `[human evaluate]` → challenge_ratings* | 0–5 rating buttons, `renderDesign` + `#saveRatingsBtn` (public/app.js), `PUT /api/sessions/:id/ratings` |
| P1.3 | `[human select]` → edit_region | rectangle drag on the photo (public/app.js, "P1.3") |
| P1.4 | `[human specify]` → edit_prompt | `#editPrompt` |
| P1.5 | `[model modify]~` → proposal_1 | `modifyImage` (SVG overlay) + `composite` (server/image.js), `POST /api/sessions/:id/proposals` |
| P1.6 / P2.3 | `[model evaluate]` → feedback_indicators* | `evaluateProposal`, `POST …/proposals/:v/evaluate` |
| P1.7 / P2.4 | `[model generate]~` → improvement_suggestions* | `suggestImprovements`, `POST …/proposals/:v/suggestions` |
| P2.1 | `[human specify]` → revision | `#revisionText` (suggestions fill it on click) |
| P2.2 | `[model modify]~` → proposal_2 | same route with `{revision, baseVersion}` |
| P2.5 | `[human select]` → back to round start | version strip, `selectVersion` → `PUT /api/sessions/:id/current` |
| P3.1 | `[human specify]` → submission (record) | Submit tab form → `POST /api/submissions` |
| P4.1 | `[model assign]` → need_categories* | `assignNeedCategories`, `POST /api/submissions/:id/assign-needs` (runs after each submission) |
| P4.2 | `[human select]` → selected_idea | gallery card click → `openIdea` |
| P5.1 | `[human evaluate]` → reaction | reaction buttons → `POST /api/submissions/:id/reactions` |
| P6.1 | `[human evaluate]` → comment | comment form → `POST /api/submissions/:id/comments` |
| P7.1 | `[human modify]` → selected_idea_2 | remix canvas → `POST /api/submissions/:id/versions` |

Fixed vocabularies (challenges, indicators, need categories, reactions) and all output validation live in `server/schemas.js`.
