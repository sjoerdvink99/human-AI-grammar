# NOTES — decisions the design did not determine

## Platform and stack
- **Web app instead of a native mobile AR/VR app.** Node 20 + Express backend, browser frontend in plain ES modules, Three.js r187 served from `node_modules` via an import map. No bundler, no framework, no TypeScript (empty repo; kept minimal). `npm run check` syntax-checks every module in place of a type checker.
- **Tests:** `node:test` unit tests for every deterministic tool step and for the validation of model output (`test/core.test.js`). A Playwright walkthrough (`scripts/e2e.mjs`) drives all four processes; Playwright is not a dependency, you pass its path in.
- **Persistence:** `virtual_scene`, the active library, the confirmed surfaces and the device pose are saved to `data/scene.json` (`PUT /api/scene`) and to localStorage. Themes are saved to `data/themes.json`. Earlier versions are not kept, because no step compares or reverts them.

## Model steps (one function: `callModel()` in `server/model.js`)
- Provider: Claude Code CLI, `claude -p <prompt> --output-format json`, with `CLAUDECODE` removed from the environment. The camera frame is written to a temp JPEG, and the prompt tells the CLI to open it with the Read tool (`--allowedTools Read`). The `result` field is parsed for the first JSON object. Timeout is 120 s.
- **model_1 (image classification):** the prompt asks for the most prominent object near the centre of the frame, taken from a fixed list of 16 classes (`SUPPORTED_CLASSES`: chair, sofa, bed, table, desk, cabinet, door, box, ball, bottle, cup, book, laptop, plant, lamp, trash_can), or `none`. It returns `{object_class, confidence, alternatives}`. The server enforces the vocabulary: any other label becomes `none`, and confidence is clamped. The alternatives are shown for information only and cannot be clicked, because picking one would add a human step the design does not have.
- **model_2 (object detection):** the prompt asks for normalized boxes `{label,x,y,w,h,confidence}` over the same class list. The server drops unknown labels, clamps boxes to 0..1, drops boxes that are too small, and keeps at most 20.
- **Trigger for model_1:** the "Recognize object" button, plus an optional "auto-scan every 6 s" toggle (to match "scans the environment"). **Trigger for model_2:** every interaction, and every 8 s while playing. Each call takes about 5 s, so it cannot run per frame.
- Loading states: the button label changes to "Recognizing…" and a hint appears over the view. During play, the inset shows "detecting…". When a call fails, a toast appears. In play, the interaction still completes but is marked unverified.

## tool_1 (AR scene understanding and tracking)
- A browser has no ARCore/ARKit, so plane detection is replaced by a **calibrated camera model**. The assistant sets camera height, tilt, FOV and heading with sliders until the cyan floor grid matches the real floor, and moves the viewpoint with W A S D and Q / E. The detected planes are:
  1. the floor (y = 0, 12 × 12 m);
  2. the top of every placed proxy that affords `support` (so you can put a potion on a table proxy);
  3. surfaces the assistant adds with "Add surface", by tapping the floor point and entering a height.
- There is no real 6-DoF tracking. When the physical phone moves, the overlay does not follow it automatically; the assistant has to move the virtual viewpoint by hand.
- **tool_1 translate (play):** for each detection box, a ray goes from the player's current pose through the box's bottom-centre and hits the floor. This is a monocular ground-plane estimate, and it assumes the object stands on the floor.

## tool_2 (affordance matching)
- A fixed table maps each class to its affordances (sit, lie, support, open, contain, pass, grasp, throw, drink, touch, light, push). Each proxy also lists its affordances. Recommendations are the interactable proxies that share at least one affordance, ranked by Jaccard overlap and then by name. The shared affordances are shown on each card. Recommendations are recomputed against the active library, so they stay correct after a theme change.

## tool_3 (placement) and interaction details
- Placement raycasts against the plane rectangles and takes the nearest hit. A placed proxy starts facing the device heading, at scale 1. Proxies placed from a recommendation store `mappedClass`.
- Gestures: drag moves a proxy on the surfaces (it never snaps onto its own top). Pinch scales and two-finger twist rotates. With a mouse: wheel scales, Shift+wheel rotates, R / Shift+R rotate 15°, + / − scale, Delete removes, Esc cancels. Panel buttons do the same things. Scale is limited to 0.2–5×. When a proxy is removed, anything resting on it drops to the floor.
- Drag-and-drop uses HTML5 DnD on desktop. On touch screens you tap a card and then tap the view, because HTML5 DnD does not work with touch.
- Proxies are drawn at 88 % opacity so the physical object stays faintly visible underneath.

## tool_4 (VR rendering, game logic, compose)
- **VR mode:** a full-screen first-person render at the calibrated camera height, with an optional side-by-side stereo view (IPD 64 mm) for a phone headset. The player starts at the assistant's last device pose. Outside the play area there are default surroundings (a ring of trees and rocks), or the theme's scene elements.
- **The game (the design says only "collecting items and interacting with furniture"):**
  - Each placed interactable becomes a task, named after its first affordance ("Sit on the stool").
  - Each `support` proxy carries a coin on top. Each `open`/`contain` proxy hides a gem that appears when you interact with it. Placed `game_object` proxies (coin, gem) are collectibles.
  - Walking within 0.7 m of a collectible collects it. You interact by facing a proxy within 1.4 m and pressing E.
  - Scoring: 100 per task, or 150 if detection confirmed the physical object near the proxy (shown as a "haptic ✓" badge), plus 50 per item. The game finishes when every task is done and every item is collected.
- **Re-anchoring:** a detected object moves the nearest proxy within 1.5 m halfway toward the detected pose. The proxy has to match the object: the same `mappedClass`, or shared affordances when the proxy was placed by hand.
- Picking up a collectible by walking to it is handled by the engine on every frame, without a model call. The design always routes `execute` through `model_2`, but waiting about 5 s to pick up a coin would break play.
- **compose:** this step is deterministic. Keywords in the theme text choose a sky/ground/fog palette: forest, space, ocean, desert, snow, spooky, candy, castle, or a default. Assets with role "scene" are arranged in a ring 9–13 m out. The other roles become `custom_proxy_library`, which keeps each asset's suggested affordances (`touch` when it has none). Validation requires a non-empty theme, a role for every selected asset, and at least one interactable. "Use in Build" replaces `proxy_library` and sets the environment. Proxies already placed from the earlier library still resolve through the default library.

## Online model library (poly_assets)
- No network dependency. `GET /api/assets?q=` serves a built-in catalog of 47 low-poly procedural models: the default library plus about 23 themed extras (space, beach, winter, halloween, candy, forest, castle). Search matches name, id or tag. Every model, in every library, is built from primitives, so the app needs no external assets.

## Layout and styling
- Dark UI. A top bar has three mode tabs: Build (AR), Play (VR) and Sandbox. Build uses a camera view at the camera's aspect ratio with a WebGL overlay, and a 360 px right-hand panel: Recognize & recommend, Selected proxy, Proxy library with category chips, a collapsible Tracking & surfaces section, and a scene summary with "Finish → Start VR". Play shows a tasks/score HUD at top left, stereo and exit buttons at top right, an operator inset with the camera feed and detection boxes, an event log, an interaction prompt, and an on-screen movement pad. Sandbox shows a searchable asset grid on the left; on the right are role menus, the theme field, a rotating 3D preview, and the saved themes. Thumbnails are rendered live with Three.js. Below 800 px width, the panel moves under the view.
- Without a camera, the user can load a photo of the room as `camera_feed`.

## Did the design remind me of a specific published system?
The design reminded me of a family of research systems rather than one system I can name with confidence:
- **Substitutional Reality** (Simeone, Velloso & Gellersen, CHI 2015): physical objects stand in for virtual ones that have similar affordances.
- **Annexing Reality** (Hettiarachchi & Wigdor, CHI 2016): virtual objects are matched to physical objects that can act as passive haptic proxies.
- **Oasis** (Sra et al.) and **VRoamer** (Cheng et al.): VR worlds generated around a real room and its obstacles.
- The identifier `poly_assets` and the phrase "online model library" pointed clearly to **Google Poly**.

I suspect there is a specific CHI/UIST-style paper where an "assistant" with a phone AR app maps proxies for a second "player" and has a "Sandbox" mode, but I cannot name it reliably, and I did not look it up.

Choices that came from this background knowledge rather than from the design:
- I described matching in terms of **affordance verbs** (sit, support, grasp, open…) and recommended only proxies with overlapping affordances, ranked by overlap. That framing comes from the Substitutional Reality line of work; the design says only "matching interaction affordances".
- The fantasy "Adventure" default theme (throne, treasure chest, potion, portal) is the kind of content used in passive-haptics demos.
- I replaced Google Poly with a local catalog because I know Poly was shut down in 2021.

Everything else (the game rules, the calibration-based plane model, the ground-plane pose estimation, the re-anchoring rule, the UI layout) is my own engineering choice for a browser-only build.
