# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Only the typed expressions are given. Every step is a **tool** step (tool_1…tool_4) plus one **human specify**;
there are **no model steps** and no generative (`~`) steps.

## Interpretation (recommended default, taken without waiting)

The structure — a spatial pose + a camera view + numeric readings, a human specifying a spatial target and a
categorical mode, a tool that plans and another that *executes* commands, numeric processing, map rendering,
audio and **haptic** output, and an automatic evaluate → execute safety rule on the pose — reads as a
**teleoperated mobile sensing robot**: an operator drives a robot through a site, it measures a scalar
environmental quantity (here: gas concentration), the readings are processed into a field map shown on a site
map, and the current reading is also rendered as sound and vibration. A safety guard retreats the robot when a
raw reading exceeds a threshold.

Actors:

| Actor | Concrete component |
| --- | --- |
| human | operator in the browser UI |
| tool_1 | spatial/rendering engine: path planner, command builder, viewport, map layers (`src/tool1/`) |
| tool_2 | data processing + sonification (`src/tool2/`) |
| tool_3 | the robot (simulated): executes commands, calibrates its sensor, runs its safety guard (`src/tool3/`) |
| tool_4 | haptic actuator: `navigator.vibrate` + an on-screen vibration indicator (`src/tool4/`) |

## Representations

| id | role medium | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact spatial | robot pose `{x, y, heading}` in metres/radians | `src/state.ts` |
| r2 | artifact visual | robot camera view (ray-cast first-person canvas) | `src/tool3/camera.ts` |
| r3 | artifact numeric | raw sensor stream: `{t, x, y, raw}` ADC counts | `src/state.ts` |
| r4 | instruction spatial | target point clicked on the map | `src/state.ts` |
| r5 | instruction categorical | motion mode: `direct` \| `planned` \| `survey` | `src/state.ts` |
| r6 | artifact spatial | planned path (waypoint polyline), shown on map | `src/tool1/planner.ts` |
| r7 | instruction record | robot command `{type:"follow_path", waypoints, speed, id}` | `src/tool1/command.ts` |
| r8 | instruction numeric | processing parameters: gain, offset, smoothing window, outlier z | `src/state.ts` |
| r9 | artifact numeric | samples `{t,x,y,value}`; r9_1 calibrated, r9_2 filtered | `src/tool3/calibrate.ts`, `src/tool2/filter.ts` |
| r10 | artifact numeric | interpolated field grid + stats (min/max/mean/peak) | `src/tool2/interpolate.ts` |
| r11 | artifact visual | site base-map image (floor plan) | `src/tool1/basemap.ts` |
| r12 | artifact spatial | map registration: world bounds covered by the base map | `src/state.ts` |
| r13 | instruction categorical | view orientation: `north-up` \| `heading-up` | `src/state.ts` |
| r14 | artifact spatial | viewport transform world→screen | `src/tool1/viewport.ts` |
| r15 | artifact visual | heat-map layer of r10 + r9_2 on the map | `src/tool1/layers.ts` |
| r16 | artifact visual | sample-track / contour layer | `src/tool1/layers.ts` |
| r17 | instruction record | sonification mapping `{frequency, pulseRate, gain, level}` | `src/tool2/sonify.ts` |
| r18 | instruction audio | synthesized pulse tone (WebAudio) | `src/tool2/audio.ts` |
| r19 | artifact haptic | vibration pattern played on device / indicator | `src/tool4/haptic.ts` |
| r20 | instruction numeric | safety threshold (calibrated units, ppm) | `src/state.ts` |
| r21 | evaluation categorical | `safe` \| `caution` \| `danger` | `src/tool3/safety.ts` |

## Transformations

| process | step | code |
| --- | --- | --- |
| P1 drive | human specify r4 + r5 | map click + mode buttons (`src/main.ts`) |
| P1 | tool_1 translate r1+r4+r5 → r6 | `planPath` (`src/tool1/planner.ts`, A* / lawnmower) |
| P1 | tool_1 translate r6 → r7 | `pathToCommand` (`src/tool1/command.ts`) |
| P1 | tool_3 execute r7 → r1,r2,r3 (loop) | `Robot.execute` / `Robot.tick` (`src/tool3/robot.ts`) |
| P2 process | tool_3 translate r3+r8 → r9_1 | `calibrate` (`src/tool3/calibrate.ts`) |
| P2 | tool_2 modify r9_1 → r9_2 | `filterSamples` (`src/tool2/filter.ts`) |
| P2 | tool_2 translate r9_2 → r10 | `interpolateField` (`src/tool2/interpolate.ts`) |
| P3 view | tool_1 translate r1+r11+r12+r13 → r14 | `computeViewport` (`src/tool1/viewport.ts`) |
| P4 | tool_1 translate r9_2+r10+r14 → r15 | `renderHeatmap` (`src/tool1/layers.ts`) |
| P5 | tool_1 translate r9_2+r10+r14 → r16 | `renderTrack` (`src/tool1/layers.ts`) |
| P6 | tool_2 translate r9_2+r10 → r17 | `sonificationMapping` (`src/tool2/sonify.ts`) |
| P6 | tool_2 translate r17 → r18 | `AudioRenderer.play` (`src/tool2/audio.ts`) |
| P6 | tool_4 execute r18 → r19 | `HapticActuator.execute` (`src/tool4/haptic.ts`) |
| P7 safety | tool_3 evaluate r9_1+r20 → r21 | `evaluateSafety` (`src/tool3/safety.ts`) |
| P7 | tool_3 execute r21+r1 → r1_2 | `Robot.retreat` (`src/tool3/robot.ts`) |

Triggers (no process descriptions exist, so chosen): P1 runs on each operator click; tool_3 ticks continuously
while a command is active; P2, P7 run after every new raw sample; P3 runs whenever r1/r13 change; P4/P5 redraw
whenever r10 or r14 change; P6 runs per new filtered sample while "Sonify" is enabled.

## Open choices and defaults

- Stack: Vite + TypeScript, vanilla DOM + Canvas 2D, Vitest for tests. No framework needed.
- The robot is simulated in the browser (no hardware). The world, field and noise are synthetic.
- Persistence: none (in-memory); "Export CSV" of samples.
- Model provider: the design has no model steps. The required swappable provider (`claude -p --output-format json`
  with `CLAUDECODE` unset) is provided in `server/model.mjs` but is not called by any step, since adding a
  model step would add a step not in the design.
- Layout: three columns — controls left, map centre, camera/readings/feedback right.
