# Poster Studio (System X)

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json` (Human-AI grammar, 5 processes). It turns a product photo into
an advertising poster: segment the product → brief & concept → copy → layout & sketch →
generated backgrounds → harmonise, compose and finish.

## Run

Requires Node 20+ and a logged-in Claude Code CLI (`claude`) on the PATH.

```bash
npm install
npm run build && npm start      # http://localhost:8787
# or, for development (Vite on :5173 proxying /api to :8787):
npm run dev
```

Optional env: `PORT`, `CLAUDE_BIN`, `MODEL_DEFAULT`, and per-role overrides `MODEL_1` … `MODEL_5`
(e.g. `MODEL_3=haiku`).

Checks: `npm run typecheck`, `npm test`.

## Model provider

Every model step goes through `callModel()` in `server/provider.ts`, which runs
`claude -p --output-format json --system-prompt … --tools ""` with `CLAUDECODE` removed from the
environment. Steps that need to see images write them to a temp dir and enable only the `Read`
tool. Replace the body of `callModel()` to swap provider.

## Design → code map

Representation ids are the field names in `src/state.ts` (comments give the `rN`).

| Step | Actor op | Code |
|---|---|---|
| P1.1 | human select (r2 on r1) | `src/steps/ProductStep.tsx` + `BoxSelect` in `src/components.tsx` |
| P1.2 | model_1 extract → r3 + r4 | `extractProduct` in `server/steps.ts`; `cutoutFromPolygon` in `src/lib/canvas.ts` |
| P1.3 | human specify r5 | brief form, `src/steps/ConceptStep.tsx` |
| P1.4 | model_2 generate~ r6 | `generateConcepts` (`server/steps.ts`) |
| P1.5 | model_2 select r7 | `shortlistConcepts` |
| P1.6 | human select r8 | concept cards, `ConceptStep.tsx` |
| P1.7 | human specify r9 | `CopyRequestForm`, `src/steps/CopyStep.tsx` |
| P1.8 | model_2 generate~ r10 | `generateHeadlines` |
| P1.9 | model_3 translate r11 | `scoreHeadlines` |
| P1.10 | tool_1 select r12 | `selectTopTexts` (`server/tools.ts`) |
| P1.11 | model_2 extract r13 | `extractKeywords` |
| P1.12 | model_2 expand~ r14 | `expandKeywords` |
| P1.13 | human select r15 + r16 | pick panel, `CopyStep.tsx` |
| P1.14 | model_2 generate~ r17_1 | `generateLayout` |
| P1.15 | human modify r17_2 | `LayoutSketchEditor` "Arrange" mode (`src/LayoutSketchEditor.tsx`) |
| P1.16 | human generate r18 | `LayoutSketchEditor` "Sketch" mode + `renderSketch` |
| P1.17 | human specify r19 | style form, `src/steps/LayoutStep.tsx` |
| P1.18 | model_2 compose~ r20 | `composeBackgroundPrompt` |
| P1.19 | model_4 generate~ r21 | `generateBackgrounds` (SVG) |
| P1.20 | tool_1 select r22 | `selectValidSvgs` / `sanitizeSvg` (`server/tools.ts`) |
| P1.21 | human select r23 | gallery, `src/steps/BackgroundStep.tsx` |
| P1.22 | model_5 translate r24 | `harmonizeBackground` |
| P1.23 | tool_2 compose r25 | `composePoster` (`src/lib/canvas.ts`) |
| P1.24 | human generate r26 | finishing canvas + export, `src/steps/FinishStep.tsx` |
| P2.1 | human specify r27 | "Revise concept…" form, `ConceptStep.tsx` |
| P2.2 | model_2 generate~ r28_1 | `generateConcepts` with `feedback` |
| P2.3 | model_2 select r28_2 | `shortlistConcepts` with `feedback` |
| P2.4 | human select r8_2 | revision cards; versions kept in `conceptVersions` |
| P3.1 | human modify r16_2 + r9_2 | "Edit & refine…", `CopyStep.tsx` |
| P3.2 | model_2 modify~ (loop) | `polishCopy`; rounds kept in `copyRounds` |
| P4.1 | human modify r17_3 r18_2 r20_2 | "Edit layout, sketch & prompt…", `BackgroundStep.tsx` |
| P4.2 | model_4 generate~ r21_2 | `generateBackgrounds` |
| P4.3 | tool_1 select (loop) | `selectValidSvgs`; rounds kept in `bgRounds` |
| P5.1 | tool_2 extract r29 | `extractGeometry` (`src/lib/canvas.ts`), `src/steps/CropTool.tsx` |
| P5.2 | human select r30 | `BoxSelect` on the geometry view |
| P5.3 | tool_2 translate r31 | `renderCrop` |

See `PLAN.md` for the interpretation of the anonymous identifiers and `NOTES.md` for every
decision the design left open.
