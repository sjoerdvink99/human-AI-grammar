# System X — remote sensing rover

![Screenshot of the rebuilt app](screenshot.webp)

A browser application built from the Human-AI grammar design in `design.json`. An operator drives a simulated
mobile robot across a site, the robot measures gas concentration, the readings are calibrated, filtered and
interpolated into a field map over the site plan, the current reading is rendered as sound and vibration, and a
safety guard makes the robot back off when readings exceed a threshold.

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest
npm run build      # type-check + production build
```

How to use: pick a motion mode (Direct / Planned / Survey) and click the map. Tick "Sonify current reading" to
hear (and, on phones, feel) the readings. Adjust calibration and filtering parameters and the safety threshold on
the left; the field map recomputes from the full sample history immediately.

## Design → code

All identifiers in the code are named after the design identifiers (`r1` … `r21`); types are in `src/state.ts`.
See `PLAN.md` for what each identifier means.

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | `[human specify]` r4 target + r5 mode | map click + mode buttons — `specify()` in `src/main.ts` |
| P1 | `[tool_1 translate]` → r6 path | `planPath` — `src/tool1/planner.ts` |
| P1 | `[tool_1 translate]` → r7 command | `pathToCommand` — `src/tool1/command.ts` |
| P1 | `[tool_3 execute]` → r1, r2, r3 (loop) | `Robot.execute` / `Robot.tick` — `src/tool3/robot.ts`; r2 `renderCamera` — `src/tool3/camera.ts` |
| P2 | `[tool_3 translate]` r3 + r8 → r9_1 | `calibrate` — `src/tool3/calibrate.ts` |
| P2 | `[tool_2 modify]` r9_1 → r9_2 | `filterSamples` — `src/tool2/filter.ts` |
| P2 | `[tool_2 translate]` → r10 | `interpolateField` — `src/tool2/interpolate.ts` |
| P3 | `[tool_1 translate]` r1 + r11 + r12 + r13 → r14 | `computeViewport` — `src/tool1/viewport.ts` (r11/r12: `src/tool1/basemap.ts`) |
| P4 | `[tool_1 translate]` r9_2 + r10 + r14 → r15 | `renderHeatmap` — `src/tool1/layers.ts` |
| P5 | `[tool_1 translate]` r9_2 + r10 + r14 → r16 | `renderTrack` — `src/tool1/layers.ts` |
| P6 | `[tool_2 translate]` r9_2 + r10 → r17 | `sonificationMapping` — `src/tool2/sonify.ts` |
| P6 | `[tool_2 translate]` r17 → r18 | `toAudio` + `AudioRenderer.play` — `src/tool2/sonify.ts`, `src/tool2/audio.ts` |
| P6 | `[tool_4 execute]` r18 → r19 | `HapticActuator.execute` — `src/tool4/haptic.ts` |
| P7 | `[tool_3 evaluate]` r9_1 + r20 → r21 | `evaluateSafety` — `src/tool3/safety.ts` |
| P7 | `[tool_3 execute]` r21 + r1_1 → r1_2 | `Robot.retreat` — `src/tool3/robot.ts` |

The design has no model steps. `server/model.mjs` holds the single swappable model-provider function
(`claude -p --output-format json`, with `CLAUDECODE` removed from the environment); nothing calls it.
