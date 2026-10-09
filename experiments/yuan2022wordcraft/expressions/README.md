# Story Studio

![Screenshot of the rebuilt app](screenshot.webp)

An AI-assisted story editor built from the Human-AI grammar design in `design.json` ("System X").
The story is a plain editable document; the side panel offers model help at the cursor, on a
selected passage, or on free-form request. Every model result is shown as candidates that you pick,
edit and then apply; each applied change is a new story version (Undo/Redo).

## Run

```bash
npm start            # http://localhost:3000, uses the local `claude` CLI
npm run start:mock   # offline, deterministic mock model
npm test             # unit + API tests with the mock provider
npm run check        # syntax check
```

Requires Node ≥ 20 and, for real output, the Claude Code CLI on `PATH`. Environment:
`PORT`, `MODEL_PROVIDER` (`claude-cli` | `mock`), `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.

## Design → code

All model calls go through `callModel()` in `lib/model.mjs` (the one provider boundary).

| Process | Step | Code |
| --- | --- | --- |
| 1 | writing_prompt → [tool compose] → seed_prompt | `lib/compose.mjs` `composeSeedPrompt` |
| 1 | [model generate]~ → opening (loaded as story) | `lib/operations.mjs` `generateOpening`, `POST /api/opening`, `app.js` "Write opening" |
| 2 | [human select] cursor | caret in `#story`, `app.js` `updateSelection` |
| 2 | [tool compose] continuation_prompt | `composeContinuationPrompt` |
| 2 | [model generate]~ continuations* | `generateContinuations`, `POST /api/continue`, "Continue writing" |
| 3 | [human select] replacement_span | text selection in `#story` |
| 3 | [tool compose] replacement_prompt | `composeReplacementPrompt` |
| 3 | [model modify]~ alternatives* | `generateAlternatives`, `POST /api/replace`, "Replace" |
| 4 | [human select] alternative | click a result card (`renderCandidates`) |
| 4 | [human modify] → story_2 | edit box + "Replace selection" (`openEditor`, `applyCandidate`, `commitVersion`) |
| 5 | [human select] elaboration_span | text selection |
| 5 | [tool compose] elaboration_prompt | `composeElaborationPrompt` |
| 5 | [model expand]~ elaborations* | `generateElaborations`, `POST /api/elaborate`, "Elaborate" |
| 6 | [human select] rewrite_span, [human specify] style_request | selection + "Rewrite as…" field |
| 6 | [tool compose] rewrite_prompt | `composeRewritePrompt` |
| 6 | [model modify]~ rewrites* | `generateRewrites`, `POST /api/rewrite`, "Rewrite" |
| 7 | [human specify] custom_request | "Ask anything" field |
| 7 | [tool compose] custom_prompt | `composeCustomPrompt` |
| 7 | [model generate]~ custom_output | `generateCustom`, `POST /api/custom`, "Ask" |
| 8 | [tool compose] meta_prompt | `composeMetaPrompt` |
| 8 | [model generate]~ suggested_requests* | `generateSuggestedRequests`, `POST /api/suggest`, "Suggest requests" |
| 8 | [human select] suggested_request | click a suggestion chip |
| 8 | [tool compose] followup_prompt | `composeFollowupPrompt` |
| 8 | [model generate]~ followup_output | `generateFollowup`, `POST /api/followup` |

The prompt actually sent for each request is visible under "Prompt sent to the model" in the results panel.
See `PLAN.md` for the plan and `NOTES.md` for decisions the design left open.
