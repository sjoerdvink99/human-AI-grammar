# Implementation notes — decisions the design did not determine

The design fixed: one process with four representations (`room` record, `images` visual collection, `composite_image` visual, `stories` audio collection), three steps (human select, generative model compose, human generate), the model being "an image-to-image generative model", and that families can begin another round. Everything below is my choice.

## Model and provider
- **No image-to-image model was available.** Only the Claude Code CLI could be used, which can read images but cannot output pixels. I made the composite an **SVG scene written by the model** that embeds the members' actual photographs (placeholders `img:0…img:N`, replaced server-side with base64 data URIs) and blends them with clip paths, masks, gradients, a shared background, and drawn motifs. This is the biggest gap from the design: a real image-to-image model would re-render the pixels, while here the photos are kept and arranged around added artwork. `composeImages()` in `server/compose.js` is the place to swap in a real image model.
- **Provider wrapper**: `callModel({prompt, cwd, readFiles})` in `server/model.js` spawns `claude -p <prompt> --output-format json` with `CLAUDECODE` removed from env, `--allowedTools Read` so it can view the image files (run with the round's folder as cwd), a 5-minute timeout, and returns the `result` field.
- **Prompt**: one compose prompt built only from the preceding state (room name, each image file, contributor name, optional caption). It asks for JSON `{title, description, story_prompts[3], svg}`. Title, description and story prompts are extras I added to support the storytelling the design describes. They are not separate steps; they come out of the same compose call.
- **Validation of the generative output**: the SVG must be one `<svg>` element under 200 KB, and **every contributed image must be referenced** (that is how "one image combining them" is enforced in code, not only stated in the prompt). It is sanitised to remove script, foreignObject, event handlers, external hrefs/urls and @import. On failure the model is retried once with the error message, then the round shows an error with "Try combining again".
- Composite SVGs are served with a strict CSP and shown in `<img>`, so any leftover active content cannot run.

## Interaction and flow
- **Joining**: create a room (room name and your name) or join with a 6-character code; the invite link is `/#CODE`. The member identity is stored in localStorage per room. There are no accounts or auth.
- **Sync**: every client polls the room every 2 s; there are no websockets.
- **Select**: one image per member per round. Re-selecting replaces it and "Take mine back" removes it. A caption ("Why this image?") is optional. Images are downscaled in the browser to at most 1280 px JPEG before upload. Accepted types are JPEG, PNG, WebP and GIF.
- **Compose trigger**: any member presses "Combine our images" once **at least two** members have added an image. Images are locked while composing and after the composite is ready.
- **Regeneration**: "Try another composition" re-runs compose on the same images, but only until the first story is recorded. After that the composite is fixed, because stories refer to it. Each composite is saved as `composite-vK.svg`, and only the latest is shown.
- **Stories (`[human generate]`, audio)**: each member records with the browser microphone (MediaRecorder), previews, optionally titles, then shares or discards. Stories are listed with audio players, the member name, time and duration. There is no transcription, because the design keeps stories as audio and adding a model step would add a step that is not in the design. Stories can also be added to composites from earlier rounds.
- **New round**: "Begin another round with new images" appears once the composite is ready. Earlier rounds stay in a tab strip with composite thumbnails, and everyone follows into the new round automatically.

## Data formats and persistence
- `data/<roomId>/room.json`: `{id, code, name, createdAt, members[{id,name,joinedAt}], rounds[{n, images[{id,memberId,memberName,file,mime,caption}], composite_image{status: idle|composing|ready|error, file, version, title, description, storyPrompts, error, startedAt, composedAt, fromImages}, stories[{id,memberId,memberName,file,mime,durationSec,title,createdAt}]}]}`. Media files sit in `round-N/` next to it. Writes are serialised per room with an in-process lock (single server).
- A "composing" status left over after a crash is reset at start-up.

## Layout and styling
- A single page. The lobby has two cards (create / join). The room has a header with room name, code, invite button and member avatars, a round tab strip, then three numbered panels stacked in process order: 1 Our images (gallery and my-image drop zone), 2 Our composite (image, title, description, story prompts), 3 Our stories (recorder and list).
- Warm palette (cream background, terracotta and teal accents), rounded cards, system UI font, and a responsive single column under 720 px.

## Libraries
- Node 20, Express 4, Multer 1 (in-memory uploads). Vanilla HTML/CSS/JS with no build step. Tests use `node:test`. Playwright was used only temporarily for a browser walkthrough and is not a dependency.

## Verification performed
- Unit tests pass (6). An end-to-end run with the real CLI: two members uploaded two photos, the model produced a valid composite that blended both photos with added artwork and gave a title, description and three story prompts. Recording a story through the browser (fake mic), recompose being blocked after a story, starting a new round, and uploading through the UI with client-side resizing all worked, with no page errors.

## Did the design remind me of a published system?
Partly. A family room where members contribute personally meaningful images that AI merges into one picture to spark intergenerational and cross-cultural storytelling feels like recent HCI research on AI-mediated family connection and storytelling, for example work on generative-AI tools for multicultural or immigrant families sharing heritage. I cannot name one specific paper with confidence, so I did not build from a particular system. From that general familiarity, not from the design, I took: the optional **caption "Why this image?"** (people say why an image matters, and the model uses it), the **story prompts** that the model returns with the composite, and the framing copy about memories, culture and belonging (also partly in the design's description). The SVG-composition approach, the "lock the composite once stories exist" rule, the round-history strip and all the technical choices are my own and come from the constraint that only the Claude CLI was available.
