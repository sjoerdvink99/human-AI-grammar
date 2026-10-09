# NOTES — decisions the design did not determine

The design gave only one expression: no goal, no descriptions, no representation
descriptions, no references, no images. Almost everything about meaning came from me.

## Interpretation
- **What the system is for.** I read it as a group storytelling app (a "story room"): people pick pictures, a model merges them into one scene, people tell spoken stories about it. The design only says `room` is a record, the pictures are visual, the model *composes*, and humans *generate* an audio collection.
- **`[human generate]` → `stories_1: audio*`.** Read as people recording their own voices telling stories. I did not use text-to-speech or any model for this step, because the actor is `human`.
- **`room_1`.** I made it a shared session record: `{id, name, theme, participants[], createdAt, selectedImageIds[], compositeVersions[], compositeImage, stories[]}`. Creating it (a form with name, optional theme, and storytellers) is the process's starting point. The design has no step for this.
- **Where `images_1` comes from.** A built-in library of 14 SVG picture cards I drew (animals, characters, buildings, vehicles, objects), plus uploads (PNG/JPEG/WEBP/GIF with a title the user types). Selection is limited to 2–6 pictures.
- **How a text model "composes" an image.** The model cannot output pixels. It returns JSON with a title, a caption, a vector background (SVG elements), and a placement for each picture (x, y, width, rotation, z-order). The server checks this against the selection, sanitizes it, and builds one self-contained 1024×768 SVG with the pictures embedded as data URIs. This happens inside the compose step; I did not add a separate tool step.
- **The model never sees the pixels of uploaded pictures.** It works from each picture's title, tags, and aspect ratio.

## Handling generative output (`~`)
- The compose call validates the output: every selected picture must appear exactly once; unknown ids are dropped; sizes, positions, and rotation (±30°) are clamped; height comes from the aspect ratio; SVG elements and attributes are whitelisted (no text, images, scripts, styles, or external `url()`). If validation fails, it retries once.
- Shows a loading state (spinner). No streaming, since the output is one JSON object.
- Regenerating ("Make another scene") keeps every earlier attempt as a version. A side strip shows the earlier attempts for comparison. The human must click "Use this scene" before stories can start.
- Lock rules: once a room has stories, its pictures and scene are fixed, because stories refer to that one scene. Changing the pictures before that clears the accepted scene.

## Interaction and layout
- A single page with a home view (create a room, list rooms) and a room view with a 3-step stepper: *Pick pictures → Scene → Tell stories*. Hash routing `#/room/:id`.
- Picking: a card grid where clicking toggles a card. Numbered badges show the pick order. A sticky tray lists the chosen pictures with a "Make a scene" button. The last tile is "Add your own picture".
- Opening the Scene step with no scene for the current selection starts composing automatically.
- Telling: the scene on the left. On the right, a "Who is telling?" field that suggests the room's participants, a big record button with a timer and level meter, and a list of stories (teller, duration, time, audio player, delete).
- Styling: a warm, child-friendly palette, rounded buttons and cards, a system rounded font. Below 820 px it switches to one column.

## Data formats and persistence
- Rooms are stored as JSON files in `data/rooms/`. Pictures, composites (SVG), and recordings go in `data/files/`. Upload metadata is in `data/uploads.json`.
- Audio is recorded in whatever format the browser's MediaRecorder supports (webm/ogg/mp4) and sent as a raw request body. The teller and duration go in headers.
- There are no accounts and no real-time sync. "Participants" are just names, and people in a room share one device or refresh to see changes.

## Libraries and model
- Node 20 + Express 4 (the only dependency). The front end is vanilla ES modules with no build step. Tests use `node --test`.
- Model: `callModel(prompt)` in `server/model.js` runs `claude -p --output-format json --tools ""` with `CLAUDECODE` removed, sends the prompt on stdin, reads `result`, and times out after 180 s. `MODEL_MOCK=1` switches to a deterministic layout for tests and offline demos.
- Compose prompt: see `buildComposePrompt` in `server/compose.js`. It includes the room name, theme, and participant count; the selected pictures (id, title, tags, aspect ratio); canvas size; a strict JSON schema; and layout rules (keep relative sizes plausible, stay inside the canvas, don't fully cover any picture).

## Verification
- `npm test`: 5 tests pass. They cover the sanitizer, validation, the prompt, JSON extraction, and the full HTTP process with the mock model.
- Live run against the real Claude CLI: picking dragon + castle + moon + child with the theme "night-time adventure" produced a valid moonlit scene in about 18 s, with all four pictures placed sensibly. Accepting the scene and uploading a story through the API worked.
- **Not verified:** I could not drive the browser UI (no headless browser installed). Microphone recording in particular was not exercised end to end. Static assets load and pass a syntax check.

## Did the design remind me of a published system?
Not strongly, and no single system came to mind with confidence. The pattern "children pick picture elements → AI composes a scene → children tell stories orally" is vaguely like research tools for children's oral storytelling and story-prompt systems (e.g. work in the StoryBuddy / story-visualization family). But the design has no `[model ...]` step for listening to or responding to the stories, which those systems usually have. So I did not model my choices on any of them.

These choices came from general priors about such systems rather than from the design:
- calling it a children-friendly "story room", and the playful card-based picture library
- treating `[human generate]` audio as voice recording
- the optional theme and participant names on the room
