# System X — guided co-writing studio

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the single process in `design.json`. The design names its
representations only `r1`…`r12`; this app interprets them as a guided
co-writing flow (see `PLAN.md` for the mapping and `NOTES.md` for every
decision the design left open).

## Run

Requires Node ≥ 20 and the Claude Code CLI (`claude`) on your PATH, logged in.

```bash
npm start            # http://localhost:3000, model steps via `claude -p`
npm run start:mock   # offline, deterministic mock model
npm test             # node:test suite (mock provider)
npm run check        # syntax check of all sources
```

No `npm install` is needed — there are no dependencies.

Environment: `PORT`, `MODEL_PROVIDER` (`claude` | `mock`), `CLAUDE_BIN`,
`CLAUDE_MODEL`, `MODEL_TIMEOUT_MS`.

## Design → code

All model calls go through `callModel()` in `src/model.mjs` (the one swappable
provider boundary). Each model operation has one function and one prompt in
`src/operations.mjs`, exposed at `POST /api/<route>` by `server.mjs`. Human
steps live in `public/app.js`.

| # | Transformation | Code |
| --- | --- | --- |
| 1 | (r1 brief) → [model generate]~ → (r2 guidingQuestions) | `generateGuidingQuestions` · `/api/guiding-questions` · stage 1 |
| 2 | (r2) → [human specify] → (r3 notes) | notes textarea, stage 2 |
| 3 | (r3) → [model generate]~ → (r3) + (r4 followUps) | `generateFollowUps` · `/api/follow-ups` · "Ask me more" |
| 4 | (r3 + r4) → [human specify] → (r3) — loop | `actions.addAnswer` (answers appended, rounds kept in `noteRounds`) |
| 5 | (r3) → [model compose]~ → (r5 synthesis) | `composeSynthesis` · `/api/synthesis` |
| 6 | (r5) → [model generate]~ → (r6 directions)* | `generateDirections` · `/api/directions` · cards, stage 3 |
| 7 | (r6*) → [human select] → (r7 chosenDirection) | `actions.choose` (click a card) |
| 8 | (r7) → [human specify] → (r7) + (r8 writerPassage) | passage textarea, stage 4 |
| 9 | (r7 + r8) → [model generate]~ → (r9 draft) | `generateDraft` · `/api/draft` |
| 10 | (r9) → [human specify] → (r9) + (r10 revisionText) | revision textarea, stage 5 |
| 11 | (r9 + r10) → [model modify]~ → (r9) — loop | `modifyDraft` · `/api/revise`; versions in `draftVersions`, view/restore |
| 12 | (r9) → [human select] → (r11 keptPassages) | `actions.togglePara`, `actions.keepHighlight` |
| 13 | (r11) → [model compose]~ → (r12 finalPiece) | `composeFinal` · `/api/final` · stage 6 |
