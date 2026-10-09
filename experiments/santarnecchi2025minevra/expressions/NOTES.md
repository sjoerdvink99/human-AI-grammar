# NOTES: decisions the design did not determine

The design gives three processes with no goal, no descriptions, no representation descriptions,
no references and no images. Everything below is my choice.

## How I read the design

- **What the system is for.** I inferred it from the identifiers (`spoken_prompt`, `vr_scene`,
  `environment`, `generated_model`, `sketchfab_scene`): a person speaks a request for an object, and it
  appears in a VR scene. The object comes either from a generative pipeline or from a 3D model library.
- **How the processes connect.** Process 1 (speech) feeds `prompt_1` to both other processes. Processes 2
  and 3 are two buttons ("Generate with AI" / "Search 3D library") that work on the same prompt,
  environment and scene. Either can be run any number of times. The scene each produces
  (`genai_scene_2` / `sketchfab_scene_2`) becomes the `vr_scene` for the next request, so objects accumulate.
- **`environment_1` (artifact categorical).** One of 7 settings: forest, beach, desert, city, snow,
  space, room. It is part of the scene (sky colour, ground colour, stars in space, walls in the room) and an
  input to `tool_1 compose`.
- **`tool_5 translate` (audio → language).** The browser Web Speech API, used push-to-talk (hold the button
  or Space). You can also type the request. The design has no step for that, but typing is needed when
  the browser has no speech support and for testing. It produces the same `prompt_1`.
- **`tool_1 compose`.** Deterministic templates. For generation: the object phrase (with spoken framing
  such as "can you add…" removed), plus the environment, plus constraints that suit image-to-3D (one object,
  whole, centred, three-quarter view, plain white background), plus the names of objects already in the
  scene so the style matches. For search: keywords only, with stop words removed. I left the environment
  out of the search query because it narrows the results too much.
- **`model_1 generate`~ (images).** There is no image model without an API key, so the Claude CLI draws
  **SVG** illustrations. I make 4 parallel calls with the same prompt and different style variations
  ("classic", "playful", "realistic", "low-poly"). Each SVG is validated and sanitised (scripts, event
  handlers, foreignObject and external hrefs are removed) and shown through `<img>` data URLs. Calls that
  fail are dropped, and the step fails only if all 4 fail. A **Regenerate** button reruns the step.
- **`tool_2 modify` (image_1 → image_2).** I read this as **background removal**, since the image goes on to
  image-to-3D. The SVG is rasterised to 512×512, and a flood fill from the border removes pixels close to
  the dominant border colour. The edge is feathered and the result is cropped and saved as a PNG with
  transparency. It runs in the browser and is shown on a checkerboard.
- **`model_2 generate`~ (image → 3D).** The PNG is written to a temp directory and `claude -p` gets only
  the `Read` tool to look at it. It returns JSON describing the object as coloured primitives (box, sphere,
  cylinder, cone, torus), with explicit coordinate conventions. The output is validated: known shapes only
  (with aliases such as cube→box), clamped finite numbers, hex colours, at most 80 parts, and at least
  1 valid part. There is a "Generate 3D model again" button.
- **`tool_4 execute` (search and download).** One library module with two operations. By default it uses a
  **bundled local catalog** of 28 procedural models, because there is no Sketchfab token and downloads need
  one. Search is keyword scoring over names and tags. Thumbnails are SVGs rendered on the server from each
  model (projection plus convex hulls, painted back to front). If `SKETCHFAB_API_TOKEN` is set, the real
  Sketchfab search and download API is used. This path is untested. It supports only `.glb` downloads,
  loaded with GLTFLoader and scaled to about 1.5 m.
- **`tool_3 compose`.** The new object is placed on the ground in front of the viewer, at about 2.2 m plus
  half its size. It is moved sideways in small steps until it doesn't overlap existing objects. It is scaled
  only if it is implausibly small or large (under 0.2 m or over 8 m). It is then auto-selected so the
  human modify step can start right away.
- **`human modify`.** On desktop: a three.js TransformControls gizmo (Move/Rotate/Scale buttons or the
  W/E/R keys), Delete, Undo (Ctrl+Z), and orbit controls for the camera. In VR: point a controller and
  hold the trigger to grab, move and rotate an object. Each completed edit is a new scene version, and up to 50
  earlier versions are kept for undo.
- **No review step before compose.** The design goes straight from `model_2` to `tool_3 compose` with no human
  evaluation, so generated models go straight into the scene. Undo and delete are how you reject one.

## Stack, data formats, persistence

- **Frontend:** Vite and TypeScript without a framework, plus three.js 0.187 (WebXR `VRButton`, OrbitControls,
  TransformControls, GLTFLoader).
- **Backend:** Express 5 in TypeScript, run with `tsx`.
- **Tests:** vitest.
- **Model provider:** `callModel()` in `server/model.ts` is the single function that talks to a model. It
  runs `claude -p <prompt> --output-format json --system-prompt … --tools ""` (or `--tools Read` for the
  image step), with `CLAUDECODE` removed from the environment and a 180 s timeout. It parses `result` from
  the JSON. JSON is pulled out of the text with a fence/brace extractor and then validated; I did not use
  `--json-schema`.
- **Data formats:** `SceneDoc {environment, objects[{id, name, source: genai|sketchfab, asset, position, rotation, scale}]}`.
  An asset is either `{kind: "primitives", model}` or `{kind: "gltf", url}`. Units are metres, y is up, and Euler XYZ rotations are in radians.
- **Persistence:** the current scene is saved to localStorage, and can be exported or imported as JSON. Undo history lives in memory only.

## Layout and styling

- A fixed 380 px control panel on the left: Request (mic plus text), Environment chips, the two action
  buttons, the composed prompt or query (read-only, so the tool step is visible), a results gallery (2-column grid
  with skeleton loading), the "From image to 3D" strip (selected → background removed → 3D status), and a Scene
  list with AI/Library badges and the edit tools. The 3D viewport fills the rest of the window and has the
  standard "Enter VR" button.
- Neutral light theme with one violet accent, system font, and toasts at the top of the viewport.
- The control panel is not available inside a VR headset. Requests are made on the desktop page, and
  only moving objects (human modify) works in VR. An in-VR panel would need extra UI the design doesn't
  describe.

## Model prompts (summary)

- **model_1:** system prompt "You are an illustrator that draws with SVG…". User prompt: the augmented prompt,
  a style variation, and the rules (512 viewBox, white background rect first, object fills about 70% of the
  canvas, no text, scripts or external images). Reply format: `{"caption", "svg"}`.
- **model_2:** system prompt "You reconstruct 3D objects from a single image as a set of coloured geometric
  primitives…". User prompt: read the PNG, plus the caption as a hint, the coordinate and unit-primitive
  conventions, and 6–60 parts. Reply format: `{"name", "parts":[{shape, position, rotation, scale, color}]}`.

## Verification

- `tsc --noEmit` is clean, the 11 vitest tests pass, and `vite build` succeeds.
- I walked through both flows in headless Chromium (Playwright) against the real CLI.
  - **Search:** "can you add a palm tree here" → thumbnails → palm tree placed.
  - **Generate:** "add a beach ball" → 4 SVGs in about 30 s → pick one → cutout → 3D model in about 15 s → placed and selected.
  - **Edit:** dragging the gizmo commits a new position, Delete removes the object, Undo restores it. No page errors.
- Not exercised:
  - Speech input, which headless browsers can't do.
  - Real VR headset interaction.
  - The Sketchfab provider, which needs a token.

## Did the design remind me of a published system?

Yes, of a type of system rather than one paper I can name with confidence. The design matches research
prototypes for **speech-driven 3D content creation in VR** that compare a **generative pipeline**
(text-to-image → background removal → single-image-to-3D, e.g. rembg plus models like Shap-E, TripoSR or
Stable Fast 3D) with **retrieval from Sketchfab**. I recall CHI/VR-venue work in this space (for example
LLM-driven mixed reality scene builders such as Microsoft's LLMR, and studies of "generate vs. retrieve"
for VR prototyping). I can't attribute this exact design to one specific paper, and I did not look one up.

Choices that came from that background knowledge rather than from the design:

- Reading `tool_2 modify` as **background removal** before image-to-3D.
- Reading `model_2 generate` as **single-image-to-3D reconstruction**.
- Reading `sketchfab_scene` and `tool_4 execute` as the **Sketchfab search and download API**, including the
  optional Sketchfab provider that returns `.glb` files.
- Making `tool_5` **speech-to-text** with push-to-talk.
- Adding constraints to the augmented prompt that suit image-to-3D (one object, centred, plain background,
  three-quarter view). Those pipelines need them, and the design doesn't say so.
- Treating `environment` as a **scene setting** (forest, beach, …) that shapes both the prompt and the scene.
