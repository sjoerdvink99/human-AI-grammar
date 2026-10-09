# NOTES — decisions the design did not determine

The design (`design.json`) gives only seven typed expressions. Its name is a placeholder ("System X"), and its
goal, description, process names, process descriptions, representation descriptions, references and images are all
empty. Every identifier is opaque (`r1` … `r21`), so nearly everything about what the system is for had to be decided.
The design does fix the step structure, the actors (one human, tool_1 … tool_4, no models), the roles and media,
and how the processes connect. The implementation keeps all of that and adds no steps.

## 1. What the system is (the main interpretation)

| Question | Choice |
| --- | --- |
| Domain | A **teleoperated mobile sensing robot** (gas-concentration survey of an indoor site). I chose this because the design has a spatial pose, a visual view and numeric readings updated together by an `execute` tool; a human specifying a spatial target and a categorical mode; a planning `translate` chain ending in a command record; map-like rendering through a spatial viewport; audio → **haptic** output; and an automatic evaluate → execute rule that changes the spatial artifact. |
| Real or simulated robot | Simulated in the browser: walls, obstacles, three hidden Gaussian gas sources, sensor noise and random spikes (`src/tool3/world.ts`). There is no hardware. |
| tool_1 | Spatial/rendering engine: path planner, command builder, viewport, map layers. |
| tool_2 | Data processing (filtering, interpolation) and sonification. |
| tool_3 | The robot: executes commands, calibrates its own sensor (P2's first step), runs the safety guard (P7). |
| tool_4 | Haptic actuator: `navigator.vibrate`, plus an on-screen "buzz" indicator where vibration isn't available (desktop). |

## 2. Meaning chosen for each representation

| id | Chosen meaning |
| --- | --- |
| r1 | robot pose `{x, y, heading}` (metres, radians) |
| r2 | forward camera view, ray-cast from the simulated site (75° field of view, shows range to the obstacle ahead) |
| r3 | raw sensor stream `{t, x, y, raw}` in ADC counts, one reading every 0.25 s of simulated time |
| r4 | target point clicked on the map |
| r5 | motion mode: `direct` (straight line, stops on collision), `planned` (A*), `survey` (lawnmower sweep over the rectangle between robot and target) |
| r6 | planned waypoint polyline |
| r7 | command `{id, type: "follow_path", mode, waypoints, speed}` |
| r8 | processing parameters: gain (ppm/count), offset (counts), smoothing window, outlier-rejection z |
| r9 | samples `{t, x, y, value}` in ppm. r9_1 = calibrated, r9_2 = outlier-rejected and smoothed |
| r10 | inverse-distance-weighted grid (1 m cells, 3.5 m radius, NaN where nothing was measured) plus min/mean/max/peak |
| r11 | base-map image: a generated floor plan by default, or an image the operator uploads |
| r12 | registration: the world rectangle (0..60 × 0..40 m) that the base map covers |
| r13 | orientation: `north-up` or `heading-up` |
| r14 | viewport transform (scale, rotation, centre, size), world → screen |
| r15 | heat-map layer image of r10 (newest r9_2 sample circled) |
| r16 | sample-track layer image: r9_2 dots coloured by value on the r10 range, peak marked ✕ |
| r17 | sonification mapping `{level, frequency, pulseRate, gain}` |
| r18 | concrete pulse train `{frequency, pulseMs, gapMs, gain}` played through WebAudio |
| r19 | vibration pattern `[onMs]`, one per audio pulse |
| r20 | safety threshold in ppm (default 90) |
| r21 | `safe` / `caution` (≥ 70 % of threshold) / `danger` |

## 3. Triggers and data flow (no process descriptions existed)

- P1 runs once per map click. tool_3 ticks continuously in a `requestAnimationFrame` loop, which closes the P1 loop: new r1, r2 and r3 are always visible, and the operator can click again at any time. Every click replaces the active command.
- Each new raw reading runs P2 (recomputed from the **full** r3 history, so changing r8 re-processes all past data), then P7, then P6 if sonification is on.
- P3 runs every frame. P4 and P5 re-render only when r10 or r14 change.
- P7 uses r9_1 (calibrated but unfiltered), as the design specifies. To keep a single spike from triggering a retreat, `danger` requires **two consecutive** readings at or above the threshold. This is my addition.
- P7 execute (r1_1 → r1_2): the robot aborts its command and drives back along up to 6 previous poses that were evaluated safe, about 3 m. While it retreats, new operator commands are refused.
- P6: each emitted audio pulse drives one haptic pulse, so tool_4 really is driven by r18. Vibration intensity is encoded as pulse length because the Vibration API has no amplitude control.

## 4. Algorithms and parameters

- Path planning: A* on a 0.5 m 8-connected grid inflated by the robot radius (0.6 m), no corner cutting, then string-pulling simplification. Survey legs are 3 m apart, and each leg is planned with A*. Corners that can't be reached are skipped.
- Motion: the robot turns in place at up to 180°/s and drives once it is within about 29° of the bearing. Speed is 1.2 m/s (0.8 m/s for survey, 1.5 m/s for retreat).
- Sensor model: counts = ppm / 0.5 + 100 + N(0, 4), with a 3 % chance of a ±80–200 count spike. The default r8 matches the true calibration, so the operator can mis-calibrate deliberately to see the effect.
- Filter: rolling median/MAD outlier rejection over 7 samples, with MAD floored at 1 ppm, then a centred moving average.
- Sonification: pitch from 220 to 880 Hz on an exponential scale and 1 to 10 pulses/s, both linear in the value's position within the r10 range observed so far. It sounds like a Geiger counter.
- Colour scale: a sequential pale yellow → orange → red → purple ramp, with a legend under the map.
- Fixed seed (`mulberry32(7)`), so runs and tests are reproducible.

## 5. Layout, styling and interaction

- Three columns. Left: Drive (P1), Map view (P3), Sensor processing (P2, r8 sliders), Safety guard (P7, r20 slider and event log). Centre: the map canvas with the legend. Right: Camera (r2) with the pose readout, readings table (r3, r9_1, r9_2, r10), a sparkline of calibrated vs filtered values against the threshold, CSV export, and Sound & haptics (P6) with r17/r18/r19 readouts and the buzz indicator.
- The header has status pills for the robot status and r21, plus a simulation-speed selector (×1/×2/×4, default ×2).
- Segmented buttons for the categorical inputs (r5, r13) and range sliders for the numeric instructions (r8, r20).
- The map shows the whole r6 faintly and the remaining route dashed (red while retreating), the r4 crosshair, the robot as a coloured arrow (blue/orange/red by r21) and a camera field-of-view wedge. A red banner appears while the robot retreats.
- Small grey `rN` tags next to controls and readouts make each design identifier traceable in the UI.
- Persistence: none (in-memory only). There is CSV export of samples (`t,x,y,raw,calibrated_ppm`).

## 6. Libraries and stack

- Vite 7 + TypeScript 5 (strict), vanilla DOM and Canvas 2D, Vitest 3 for tests. No UI framework, map library or chart library.
- WebAudio for r18 and the Vibration API for r19.
- Model provider: the design has no model steps, so no prompts exist. As instructed, a single swappable provider function lives in `server/model.mjs` (`claude -p --output-format json`, prompt on stdin, `CLAUDECODE` removed from the environment). Nothing calls it, and no backend server is started, because adding one would mean adding steps the design doesn't have.

## 7. Verification

- `npm run typecheck` and `npm run build` pass. `npm test` passes 11 tests, covering at least one step of every process.
- I walked through the built app in headless Chromium. All seven processes were reachable: a planned drive produced r7 and moved the robot; r9/r10 statistics and the heat map and track layers updated; with sonification on, r17/r18/r19 updated; switching to heading-up and launching a survey worked; the survey hit the threshold and triggered an automatic retreat. No console errors.
- I couldn't test physical vibration (no device). On desktop, tool_4 shows only the on-screen indicator.

## 8. Did the design remind me of a specific published system?

No. I couldn't identify a particular paper or system from this design, and without names, a goal or descriptions
there was nothing distinctive to match. The interpretation came from the structure of the expressions plus general
background knowledge, not from any one system:

- **Teleoperated / semi-autonomous robots for hazardous-environment sensing** (e.g. gas or radiation mapping with mobile robots) in general. This is where the domain choice, the "retreat when the reading is too high" reading of P7, and the camera feed + map + pose layout come from.
- **Standard robotics practice**: A* planning, lawnmower survey patterns, waypoint-following commands as JSON-like records.
- **Data sonification conventions**: the Geiger-counter-style pitch and pulse-rate mapping, and driving vibration from the audio signal (audio-to-haptic, as used by voice-coil actuators). The latter is how I read "`[tool_4 execute]` audio → haptic".
- **Environmental mapping**: IDW interpolation to a heat map over a floor plan.

Any of these could differ from what the original system does. For example, r2/r11 might be satellite or drone imagery
rather than a camera and floor plan, r3 might be something other than a single gas reading, and P7 might be a geofence
or collision check rather than a concentration threshold.
