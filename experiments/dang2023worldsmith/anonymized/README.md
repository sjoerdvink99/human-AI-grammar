# System X — image creation workspace

![Screenshot of the rebuilt app](screenshot.webp)

A web app implementing the Human-AI grammar design in `design.json`. You generate candidate images from a prompt, pick one as the
working image, refine it by reference/sketch, regional instructions, or blending in another image, and explore variations in
a branching graph. Two further modes cover sketch-to-image and layout-based scene composition.

All model steps run through the local **Claude Code CLI** (`claude -p --output-format json`, started with `CLAUDECODE` unset).
Claude draws by writing **SVG**, so every generated image is a validated, sanitized 512×512 SVG.

## Run

```bash
npm install
npm run dev          # API on :8787 + Vite on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:8787
```

Requirements: Node 20+ and a logged-in `claude` CLI on `PATH`. Optional env: `CLAUDE_MODEL` (default `sonnet`), `CLAUDE_BIN`, `PORT`.
Each candidate takes about 20–50 s. The candidates in a collection run in parallel and appear as they finish.

Checks: `npm run typecheck`, `npm test`, `npm run build`. With the server running, `npx tsx scripts/smoke.ts` calls every model operation once.

## Code map: design → code

| Process | Transformation | Code |
|---|---|---|
| P1 | `(r1 prompt) [model generate]~ → (r2)*` | `PromptPanel.tsx` → `server/operations.ts` `generateFromPrompt` |
| P1 | `[human select] → r3` | "Make working image" in `CandidateGrid` → `setWorking` (`src/state.tsx`) |
| P2 | `(r4) [human generate] → r5` | `ReferenceInput.tsx` (sketch pad → SVG, or upload) in `SketchMode.tsx` |
| P2 | `[model generate]~ → (r6)*`, `[human select] → r7` | `generateFromSketch`; "Choose" → `sketch.chosen` |
| P3 | `[human generate] → r5_2` | `ReferenceInput` in `ReferenceEdit.tsx` |
| P3 | `(r3 + r1 + r5) [model modify]~ → (r6)*`, select `→ r3_2` | `modifyWithReference`; `setWorking` |
| P4 | `[human specify] (r8)*`, `[human select] (r9)*` | instruction rows + rectangles on `BoxCanvas` in `RegionalEdit.tsx` |
| P4 | `[tool translate] → (r10)*` | `src/tools/regions.ts` `translateRegions` |
| P4 | `[model modify]~ → (r11)*`, select `→ r3_3` | `modifyRegions`; `setWorking` |
| P5 | `(r1 + r2*) [tool compose] → r12` | `src/tools/graph.ts` `composeGraph`, called automatically after each P1 generation |
| P6 | `[human select] r13`, `[tool extract] → r1, r3` | node click in `GraphPanel.tsx` → `extractNode` |
| P6 | `[human modify] r1_2`, `[model modify]~ → (r14)*` | inspector prompt field → `modifyFromNode` |
| P6 | `[tool expand] → r12_2`, `[human select] → r15` | `expandGraph`; click the new node |
| P7 | `[human select] r13_2`, `[human specify] r16` | node click + "Branch with a new instruction" |
| P7 | `[model generate]~ → (r17)*`, `[tool expand] → r12_3` | `generateBranch` (with `lineage` prompts from r12); `expandGraph` |
| P7 | `[human select] → r18` | "⧉ blend" on a graph image node → `state.blendSource` |
| P8 | `(r3 + r18) [human compose] → r19` | drag/resize overlay in `BlendEdit.tsx` → `src/tools/overlay.ts` `composeOverlay` |
| P8 | `[human select] r20`, `[human specify] r21`, `[model modify]~ → (r22)*`, select `→ r3_4` | region + instruction → `blendRegion`; `setWorking` |
| P9 | `(r3 + r23*) [human compose] → r24* + r25` | `SceneMode.tsx` element pool + layout `BoxCanvas` |
| P9 | `[human specify] r26`, `[tool translate] → r27`, `[model compose]~ → r28` | description field; `translateLayout`; `composeScene` |
| P10 | `[human modify] r25_2 → [tool translate] → [model compose]~ → r28_2` | edit layout, then "Recompose" (earlier r28 versions stay in a strip) |

The model provider is a single function, `callModel()` in `server/provider.ts`. Each operation has its own prompt in `server/operations.ts`.
Generated SVG is validated and sanitized in `shared/svg.ts`, with one automatic retry when the output is not valid SVG.
