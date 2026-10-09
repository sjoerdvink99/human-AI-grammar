# NOTES — decisions the design did not determine

The design gave only the expression: no name beyond "System X", no goal, no descriptions, no representation descriptions, no references and no images. Almost everything about *what the system is for* had to be decided.

## Domain and meaning of the representations
- **Domain**: picture-book page maker ("Scene & Voice"). Chosen because it is a coherent reading of record → chosen visuals → one composed visual → human-produced audio takes.
- **r1 (artifact record)**: a story page with fields `title, text, setting, mood, age`. Mood and age are fixed menus; text fields are free.
- **Where r1 comes from**: the process *starts* from r1, so it is entered through a form (an editable starting input, not a transformation). It stays editable throughout because it is the artifact being worked on; edits autosave after 500 ms.
- **r2* (artifact visual collection)**: the elements the human selects. Source is a built-in library of 24 hand-drawn flat SVG cut-outs (sun, moon, tree, cat, castle, …) plus user image uploads (downscaled to 512 px PNG data URLs, named by the user via a prompt dialog because the model only sees names, not pixels).
- **r3 (artifact visual)**: one composed scene. The Claude CLI cannot emit images, so "compose" means the model produces a *layout* (sky/ground colours, horizon, per-element x/y/scale/flip/z, caption, one-sentence rationale) and deterministic code renders it to an 800×500 SVG. I considered this an implementation detail of the model step, not an extra tool step in the design.
- **r4* (artifact audio collection)**: narration takes recorded by the human with the microphone (`[human generate]` read as "the human produces audio"). Stored as webm/ogg/mp4 files; each take records which scene version it was recorded over and is marked if that is no longer the current scene.

## Generative-output handling (`~`)
- Loading overlay ("Composing…") and status text while the CLI runs (5–60 s).
- Validation/repair: unknown or duplicate ids dropped, missing selected elements placed by a fallback row (and reported), numbers clamped, invalid colours replaced with defaults.
- Regeneration via "Recompose scene"; every composition is kept as a version with clickable thumbnails to switch back. Warning shown when the selection changed since the current scene was composed.
- Download of the current scene as SVG.

## Model prompt
- One prompt for the compose operation, built only from r1 fields and r2 element names/tags (`buildComposePrompt` in `server/compose.js`). The system prompt (passed with `--append-system-prompt`) is "You are a picture-book illustrator who arranges cut-out illustrations into a single scene. You reply with JSON only." It asks for a JSON object with the layout schema, perspective-aware sizes, base-anchored y, and a caption of 12 words or fewer.
- Provider: `claude -p --output-format json`, prompt on stdin, `CLAUDECODE` removed from env, 180 s timeout, `result` field parsed, JSON extracted from fenced or bare text. All behind `callModel()`.

## Stack, data, layout, styling
- Node 20, zero dependencies: `node:http` server, vanilla ES-module frontend, `node:test` tests. Library and renderer in `shared/` are used by both browser and tests.
- Persistence: one JSON file per project in `data/projects/`, audio files in `data/audio/`. Multiple pages/projects with a header dropdown and "+ New page"; last opened remembered in localStorage.
- Layout: three columns (1 Story page · 2 Pick elements · 3 Compose scene + 4 Record narration) with numbered step badges; stacks into one column under 1100 px.
- Styling: warm off-white background, slate header, sage-green accent, Georgia serif for title and caption, flat illustration style. Caption rendered as a translucent band at the bottom of the scene.
- Interaction: click a library card to toggle selection; click a tray item to remove; text filter over names/tags; the record button toggles to stop and shows a timer; deleting a take asks for confirmation.
- Gating: compose is disabled with no elements selected; recording is disabled (and rejected by the server) until a scene exists, following the design order.

## Verification performed
- Unit tests (5) pass: validation and repair, prompt contents, compose with an injected fake model, empty-selection rejection, JSON extraction.
- End-to-end with the real CLI: created a page, selected 4 elements plus one invalid id (dropped by the server), composed (about 5 s, valid layout, no repair needed), rendered the SVG to PNG and checked it visually (sun in the sky, bird in the tree, cat in the foreground, caption), and uploaded a narration take. I tested the browser UI (MediaRecorder, clicking) only with syntax checks and by serving the files. I did not drive it in a real browser.

## Did the design remind me of a published system?
Not of a specific one. The abstract shape (select visual assets → model composes one image → produce audio) loosely suggests generic AI storybook or children's picture-book creation tools and "visual storytelling with narration" research prototypes, but I could not name a single paper that this expression matches. I did not look anything up; I ran the plugin's `similar`/`search` commands only to check if references existed (there were none). Their nearest matches (ArtInsight, LifeInsight, MusicScaffold, PaperTok) did not shape my choices.

Choices that came from general background knowledge rather than from the design:
- The picture-book/storytelling domain itself and the page fields (title, text, setting, mood, reader age), based on common conventions of children's book authoring tools.
- Reading `[human generate]` on audio as the user recording their own narration, as read-aloud storybook apps do.
- Turning "compose" into layout generation over clip-art cut-outs. This came from the constraint that no image model was available, and from familiarity with layout-planning approaches in which an LLM places objects by producing coordinates.
