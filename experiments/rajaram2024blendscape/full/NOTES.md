# NOTES — decisions the design did not determine

## Stack and libraries
- **Repository was empty.** I chose Vite + React 18 + TypeScript for the client and Express 5 + `ws` run with `tsx` for the server. Shared types and geometry live in `shared/`. Tests use Vitest. The e2e walkthrough uses Playwright.
- **Person segmentation (process 1, tool_1 extract):** MediaPipe Tasks Vision `ImageSegmenter` with the `selfie_segmenter` model. The wasm runtime and model are served locally (`scripts/fetch-model.mjs`). If loading fails, the app falls back to an elliptical portrait mask. The design marks this step as tool_1 (deterministic), so I used a local, non-LLM segmenter rather than a model call.
- **No WebRTC.** Each tab streams its segmented cutout as WebP-with-alpha frames (about 7 fps, 480×360) over a WebSocket. This was simpler than signalling and good enough on localhost or a LAN. Audio is not implemented: the design is about environments, not conversation.
- **Persistence:** in memory on the server, for a single shared room. History survives page reloads but not server restarts.

## Model steps (all through `callModel()` → `claude -p --output-format json`)
- **Provider swap point:** `server/model.ts › callModel({role, system, prompt, images})`. Each call uses `--system-prompt`, `--tools Read` (only when images are attached), `--no-session-persistence`, `--setting-sources ''` and `--strict-mcp-config`. It is spawned with `CLAUDECODE` deleted from the env. Images are written as files into a per-call temp dir, and the prompt asks the model to Read them. The default model is `sonnet`, set with `CLAUDE_MODEL`.
- **Image models emit SVG.** A text model cannot output pixels, so model_2, model_3 and model_4 return an SVG document. The server sanitises it (no script, foreignObject, external href or event handlers) and forces the size and viewBox. The client rasterizes it. To stay close to inpainting semantics, only the masked area is replaced:
  - process 1 inpainting: the model paints an SVG patch for the hole's bounding box. It is blended in only where the (dilated, feathered) person mask was.
  - process 2 generation: the model paints the whole 1024×576 scene from the masked composite, where magenta marks the gaps. The real preserved background pixels are then laid back on top with feathered edges (`blendPreserved`).
  - process 5 region edit: the model paints an SVG for the selected rectangle only. It is pasted with an inward feather (`pastePatch`). The model sees the region outlined in cyan plus its pixel position and scale, which is the "grounding".
  - processes 3 and 4 (model_3, img2img with structural conditioning): the model sees the source image and gets a structure-strength value. The value is turned into three verbal levels of how strictly to keep the geometry.
- **model_1 expand** returns JSON `{objects[], style[], lighting, palette[]}`. It is validated (at least one object and one style, capped lengths). The prompt asks for at least one piece of furniture people can sit behind, so that process 6 has something to work with.
- **model_5 extract (semantic segmentation)** returns polygons in pixel coordinates. When the scene came from an SVG, the SVG source is included so coordinates are exact. Polygons are normalised and clamped, and degenerate ones are dropped. There is also a post-validation (`plausibleForeground`) that drops "foreground objects" that would cover a participant's face or most of the stage. I added it after the first walkthrough segmented a preserved background patch as a "sofa" and hid a participant behind it.
- **Prompts** tell each model what it is ("You are a diffusion inpainting model…"). They are built only from the representations in the preceding state, including the participant layout (as frame boxes) wherever `video_layout` is in the state.
- **tool_1 compose (prompt):** a deterministic template: subject (activity, theme or instruction); "containing" objects; style; lighting; palette; a fixed suffix about perspective.

## Representations and data formats
- Stage: 1024×576 (16:9). Coordinates are normalised to 0..1.
- `video_layout`: `{[participantId]: {x, y, scale}}`. The anchor is bottom-centre and `scale` is the frame height as a fraction of the stage. Each feed is a 4:3 frame. New participants are spread evenly at scale 0.45.
- `composition_settings_1`: a per-participant "preserve" fraction (default 50%). The preserved part is the centred sub-rectangle of that participant's background slot, so the real room appears directly around the person.
- `composition_settings_2` (process 3) and `restyle_settings`: a single "keep structure" slider (defaults 70% and 75%).
- `foreground_objects`: `{label, points, png}`. The png is a full-stage transparent layer, clipped to the polygon and drawn above the participants.
- `scene_history` entries: `{id, time, label, process, environment png, svg, layout, foreground, thumbnail}`.
- Sources with a portrait aspect are cover-cropped mostly from the bottom, so heads are kept.

## Interaction and layout
- Layout: the stage is on the left with the participants list below it. A tabbed panel on the right has the tabs Generate / From image / Restyle / Edit region / Placement / History. The panels stay mounted, so progress and restyle rounds survive tab switches.
- Joining (process 1 trigger) uses the "Join with camera" or "Join with image/video…" button. The background is captured and inpainted about 0.7 s after the feed starts. A ↻ button re-runs process 1, for example after the camera moves.
- Process 2 starts when the user presses "Generate environment" (it needs an activity or a theme, and at least one prepared background). Before any environment exists, the stage shows each person's prepared background faintly in their slot, so the layout can be set up.
- Process 4 loop: "Restyle again" always restyles the *current* environment. Each round is kept as a thumbnail, and clicking one makes it the current scene again.
- Process 5: in the Edit tab the stage switches to rectangle drawing (rectangles, not free-form outlines).
- Process 6: drag to move and scroll to scale. Sliders are offered as well. "Seat behind furniture when dropped" (on by default) runs tool_1 modify after each drag or scale gesture. "Auto-arrange around furniture" runs it for everyone and spreads people who share a table. The seating rule puts the furniture's top edge at 62% down the participant's frame. Depth scaling comes from the furniture's height on screen. For thin counters a minimum scale of 0.3 is kept.
- Process 7: clicking a history thumbnail restores the environment, foreground layers and saved positions. Participants who were not in the saved design keep their current position.
- Generative states: a step-by-step progress list, a shared "busy" banner on every participant's stage, an error message with Retry, and "Generate again" or "Restyle again". The intermediate artifacts (masked backgrounds, prompt details as chips, the composed prompt) are shown read-only, because the design has no human step between them.
- Styling: dark UI, system font, one blue accent colour.

## Places where I followed the design literally even though it is debatable
- Only process 2 writes to `scene_history` (its last step). Results from restyling, image priors or region edits are not added to the history. They can still be reached through the restyle rounds strip, or by regenerating.
- Processes 4–6 always work on the *current* shared environment, whichever process produced it. The design names `blended_environment_1/2/3` as inputs, but processes 3 to 6 connect to each other.
- No human review gate is inserted before results are committed. In the design, the model steps are followed directly by tool steps and no human step comes in between. Instead, every result can be regenerated or reverted (rounds, history).

## Did the design remind me of a published system?
Yes. The combination of features reminded me of research prototypes on **generative backgrounds and shared virtual spaces for video conferencing**. These features are: segmenting video-call participants, inpainting their backgrounds, generating a shared "blended" environment between them, an LLM suggesting objects and style, img2img with ControlNet-style structural conditioning, GLIGEN-style grounded region edits, and seating people behind segmented furniture. I believe there is a CHI/UIST-era paper along these lines, possibly from a group working on "blended" spaces for video meetings. I do not remember its title, authors or interface with any confidence, and I did not look it up.

My background knowledge, not the design, shaped these choices:
- Reading model_3 as "img2img with ControlNet-like structure conditioning". The design says "structural conditioning"; I turned that into a single structure-strength slider. That is a common diffusion UI convention, not something I remember from a specific paper.
- Reading model_4 ("grounded text-to-image") as GLIGEN-style box grounding. That is why the region is a rectangle with a position and scale in the prompt.
- The idea that the foreground objects are drawn *above* the participant layers, so people appear seated behind tables. The design says this in words; the exact z-order rule and the "table-top at about 60% of the frame" heuristic are my own.
- Using magenta to mark the mask for the model, and feathered blending of the real pixels back in. These come from general inpainting practice, not from the referenced system.

I did not reproduce any specific interface, name or visual identity from a published system. The layout, styling and all prompts are my own.
