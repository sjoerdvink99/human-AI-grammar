# System X — outline-first writing workspace

Built from `design.json` (Human-AI grammar, 16 processes). The writer pastes **notes** (r1), builds an
**outline** (r9) with the model, drafts **prose** (r13) from it, and keeps working on outline and draft side by side.

![screenshot](docs/screenshot.png)

## Run

```bash
npm install
npm run dev          # server on :8787 (model calls), client on http://localhost:5173
npm run build        # typecheck + production bundle in dist/
npm start            # serve dist/ and the API on :8787
npm test             # unit tests for the deterministic tool steps
npm run typecheck
```

Model calls go through `callModel()` in `server/model.ts`, which runs the local Claude Code CLI
(`claude -p --output-format json --json-schema … --tools ""`) with `CLAUDECODE` removed from the environment.
Swap the provider there. `MODEL_PROVIDER=mock` gives an offline stub; `CLAUDE_MODEL`, `MODEL_CONCURRENCY`,
`MODEL_TIMEOUT_MS` tune the CLI calls.

`scripts/ui-walkthrough.cjs` drives every process in a real browser (needs Playwright installed separately).

## Design → code

| Process | Grammar (abridged) | Where |
| --- | --- | --- |
| P1 build outline | select r2 → tool compose r3 → model generate r4* → select r5* → compose r6* → model generate r7* → select r8* → compose r9 | `NotesPanel.tsx` (select), `OutlineWizard.tsx`, `server/prompts.ts` `generateMainIdeas` / `generatePoints`, `shared/outline.ts` `composeOutline` |
| P2 notes → outline | modify r1 → select r10 → tool compose r9_2 → modify r9_3 | `NotesPanel.tsx` `addSnippet`, `OutlinePanel.tsx` inline edit |
| P3 edit outline | modify r9 | `OutlinePanel.tsx` `TreeNode` (edit, add, move, delete) |
| P4 draft | compose r11* → model generate r12* → compose r13 | `OutlinePanel.tsx` `draftAll`, `client/src/drafting.ts`, `prompts.ts` `generateSections`, `outline.ts` `composeDraft` |
| P5 resync (loop) | modify r9_5 → compose r14* → model generate r15* → compose → synced state | `OutlinePanel.tsx` `updateChanged`, `drafting.ts` `changedSections` |
| P6 brainstorm (loop) | select r16 → compose r17 → model r18* → select r19* → compose r20* → model r21* → select r22* → compose (no commit) | `Flows.tsx` `Brainstorm`, `prompts.ts` `brainstormAngles` / `brainstormIdeas` |
| P7 expand node | select r23 → model r25* → select r26* → compose r9_6 → compose r27* → model r28* → compose r13_2 | `Flows.tsx` `Grow mode="children"`, `prompts.ts` `generateChildren` |
| P8 critique & revise | select r29 → model evaluate r31* → select r32* → model modify r34* → select r35 → tool modify r13_3 | `Flows.tsx` `Critique`, `prompts.ts` `critique` / `reviseForCritiques`, `outline.ts` `replaceSpan` |
| P9 sibling items | select r36 → model r38* → select r39* → compose r9_7 → compose r40* → model r41* → compose r13_4 | `Flows.tsx` `Grow mode="siblings"`, `prompts.ts` `generateSiblings`, `outline.ts` `addSiblingsAfter` |
| P10 consistency (loop) | select r42 → modify r9_8 → tool extract r43* → select r44 → model r46* → select r47 → tool modify r9_9 → model r49 → tool modify → back to r43* | `Flows.tsx` `Consistency`, `outline.ts` `extractRelated`, `prompts.ts` `reviseNode` / `changeNote` |
| P11 direct draft edit | select r50 → modify r13_5 | `DraftPanel.tsx` `Section` textarea |
| P12 alternative section | select r51 → model r53* → select r54 → tool modify r13_6 | `Flows.tsx` `Alternatives`, `prompts.ts` `alternativeSections` |
| P13 rewrite (loop) | select r55 → extract r56 → specify r57 → compose r58 → model modify r56 (repeat) | `Flows.tsx` `Rewrite`, `prompts.ts` `rewriteExcerpt` |
| P14 apply rewrite | select r59 → tool modify r13_7 | `Flows.tsx` `Rewrite` "Apply selected version" |
| P15 text → outline | select r60 → tool match r61 | `DraftPanel.tsx` `readSel`, `outline.ts` `matchSpanToNode` |
| P16 outline → text | select r62 → tool match r63 | `OutlinePanel.tsx` `selectNode`, `outline.ts` `matchNodeToSpan` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
