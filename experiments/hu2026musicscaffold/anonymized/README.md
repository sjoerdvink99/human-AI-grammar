# Patchwright — a sound-design assistant built from `design.json`

![Screenshot of the rebuilt app](screenshot.webp)

You describe a sound in words. The app writes a structured spec, picks the closest synth preset from a library,
edits it, and renders it to audio with a spectrogram. You can then edit the spec and regenerate it, or ask a second
model for a reference sound, compare the two, and fold the suggested changes back in.

## Run

```bash
npm install
npm run dev          # http://localhost:5173 (Express + Vite middleware)
npm test             # deterministic tool tests (parser, tool_1, tool_2, tool_3/4)
npm run typecheck
npm run build && npm start   # production build
```

You need the Claude Code CLI (`claude`) on PATH and logged in. Every model step runs
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from its environment, through
`callModel()` in `server/llm.ts`. To use a different provider, replace that one function. Optional env vars:
`MODEL_1`, `MODEL_2`, `MODEL_3` (per-role model override), `CLAUDE_BIN`, `PORT`.

## Design → code map

Representations (`shared/types.ts`):

| id | meaning here | code |
| --- | --- | --- |
| r1 instruction language | free-text request | `request` state, `App.tsx` |
| r2* artifact formal | preset library in the SynthPatch DSL | `server/library/*.patch`, `shared/patch.ts` |
| r3 instruction record | `SoundSpec` | `SpecEditor.tsx`, `validateSpec()` |
| r4* artifact language | descriptive phrases | `Round.phrases` |
| r5 artifact formal | matched preset | `Round.presetId` → library text |
| r6 instruction record | `PatchEdit[]` | `Round.edits` |
| r7 artifact formal | edited patch | `Round.patch`, `PatchView.tsx` |
| r8 artifact audio / r9 artifact visual | WAV + spectrogram PNG | `Rendering`, `Media.tsx` |
| r10 instruction categorical | reference style | `ReferenceState.style` |
| r11 artifact audio | reference sound | `ReferenceState.rendering` |
| r12 evaluation language | comparison text | `ReferenceState.evaluation` |
| r13* artifact record | spec suggestions | `ReferenceState.suggestions` |

Transformations:

| process | step | function | file |
| --- | --- | --- | --- |
| 1 | model_1 expand~ | `expand()` → `POST /api/expand` | `server/steps.ts` |
| 1–3 | model_2 match | `match()` → `POST /api/match` | `server/steps.ts` |
| 1–3 | model_1 generate~ (r6) | `planEdits()` → `POST /api/plan-edits` | `server/steps.ts` |
| 1–3 | tool_1 modify | `applyEdits()` → `POST /api/apply` | `shared/patch.ts` |
| 1–3 | tool_2 translate | `renderPatch()` + `spectrogramPng()` → `POST /api/render` | `server/synth.ts`, `server/spectrogram.ts` |
| 2 | human modify | spec form + "Regenerate from spec" | `web/src/SpecEditor.tsx`, `App.tsx` |
| 2, 3 | model_1 generate~ (r4_2) | `describe()` → `POST /api/describe` | `server/steps.ts` |
| 3 | human specify | style buttons | `web/src/ReferencePanel.tsx` |
| 3 | model_3 generate~ | `generateReferencePatch()` + render → `POST /api/reference` | `server/steps.ts` |
| 3 | tool_3 evaluate | `extractFeatures()` + `evaluate()` → `POST /api/compare` | `server/features.ts` |
| 3 | tool_4 compose | `composeSuggestions()` → `POST /api/compare` | `server/features.ts` |
| 3 | human modify | suggestion checkboxes write into the spec; "Regenerate with feedback" | `ReferencePanel.tsx`, `App.tsx` |

The browser runs each process (`runProcess()` in `App.tsx`) and shows every step's status in the step tracker.
Each finished round is stored as a version (spec, phrases, preset, edits, patch, media) so you can play it,
A/B it against the current version, or restore it. Versions are saved in localStorage.
