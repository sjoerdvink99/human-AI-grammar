# System X — terrain explorer

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from the Human-AI grammar design in `design.json`.
The design is fully abstract (identifiers `r1`…`r29`, no goal or descriptions),
so it was turned into a concrete **terrain explorer**: a heightfield with named
sites (`r1`), a view spec (`r2`) rendered to a map (`r4`), and the twelve
processes as ways of changing or deriving views. See `PLAN.md` for the
identifier-by-identifier mapping and `NOTES.md` for every open decision.

All actors in the design are `human`, `tool_1` and `tool_2`, so there are **no
model calls**: everything runs in the browser and is deterministic, except
`tool_2` (speech recognition through the Web Speech API).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest: tool_1 operations
npm run build      # typecheck + production build
```

Speech input needs a browser with the Web Speech API (Chrome, Edge, Safari).
Elsewhere, type the command in the field under the microphone button.

## Design → code

The header shows the last process that ran, in design notation.

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | `[human specify]` r3 | `src/components/SettingsPanel.tsx` (Apply) |
| | `[tool_1 modify]` r2_1 → r2_2 | `applySettings` in `src/tools/tool1.ts` |
| | `[tool_1 translate]` → r4_1 | `translateView` in `src/render/render.ts` |
| P2 | `[human select]` r5 | brush mode / shift-drag in `src/components/MapView.tsx` |
| | `[tool_1 modify]` → r2_3 | `zoomToSelection` |
| | `[tool_1 translate]` → r4_2 | `translateView` |
| P3 | `[human specify]` r6 | Landform mode / alt-click in `MapView.tsx` |
| | `[tool_1 select]` r7 | `selectRegionAt` |
| | `[tool_1 modify]` → r2_4 | `focusRegion` |
| | `[tool_1 translate]` → r4_3 | `translateView` |
| P4 | `[human specify]` r8 | 🎙 button in `src/components/VoicePanel.tsx` |
| | `[tool_2 translate]` r9 | `transcribe` in `src/tools/tool2.ts` |
| | `[tool_1 extract]` r10 | `extractCommand` |
| | `[tool_1 modify]` → r2_5 | `applyCommand` |
| | `[tool_1 translate]` → r4_4 | `translateView` |
| P5 | `[human specify]` r11 | Navigate mode drag/wheel in `MapView.tsx` |
| | `[tool_1 execute]` → r2_6 | `executeNavigation` |
| | `[tool_1 translate]` → r4_5 | `translateView` |
| P6 | `[tool_1 select]` r12* → r13 | `selectReading` (`ReadingsPanel` in `src/components/Panels.tsx`) |
| | `[tool_1 modify]` → r2_7 | `focusSite` |
| | `[tool_1 translate]` → r4_6 | `translateView` |
| P7 | `[tool_1 assign]` r14* + r15* → r16* | `assignScores` (`RecommendPanel`) |
| | `[tool_1 select]` r17 | `selectBest` |
| | `[tool_1 modify]` r14_1 → r14_2 | `refineBookmarks` |
| | `[tool_1 select]` r18_1 | `selectBest` |
| | `[tool_1 translate]` → r4_7 | `translateBookmark` into the main map (`MapView`, banner) |
| P8 | `[human select]` r19 | gallery thumbnail click (`BookmarkPanel`) |
| | `[tool_1 translate]` → r20_1 | `translateBookmark` (preview) |
| P9 | r21 query form → `[tool_1 select]` r18_2 | `queryBookmarks` (`BookmarkPanel` “Find a view”) |
| | `[tool_1 translate]` → r20_2 | `translateBookmark` (preview) |
| P10 | `[tool_1 execute]` r4_1 → r22 | `executeFilter` (`ExportPanel`) |
| | `[tool_1 execute]` r22 → r23 | `executeCompose` |
| P11 | `[tool_1 extract]` r1 → r24 | `extractContours` (`ContourPanel`) |
| | `[tool_1 translate]` → r25 | `translateContours` |
| P12 | `[human specify]` r27 | click image then terrain, `src/components/OverlayPanel.tsx` |
| | `[tool_1 modify]` → r28 | `modifyRegistration` |
| | `[tool_1 translate]` → r29 | `translateOverlay` |

Types for every identifier are in `src/design/types.ts`; the synthetic data
(`r1`, `r12`, `r14`, `r15`) is generated in `src/data/terrain.ts`.
