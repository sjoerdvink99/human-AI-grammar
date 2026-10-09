# NOTES: decisions the design left open

`design.json` gives five process expressions and nothing else. It has no goal, no descriptions, no representation notes, no references, and no images. Everything below is my choice.

## Interpretation and content
- **Domain.** The identifiers (`diaolou_rendering`, `heritage_*`, `authenticity_rules`, `historical_scenes`) point to the diaolou watchtowers of Kaiping, Guangdong. I read the app as heritage education (processes 1–2) plus creative scene-making that stays authentic (processes 3–5).
- **heritage_knowledge.** 11 short encyclopedic sections that I wrote from general knowledge: overview, origins, bandits and floods, emigration, tower types, materials, styles, villages, Ruishi Lou, UNESCO, conservation. A domain expert has not checked them. They are static TypeScript data, not a retrieval corpus.
- **heritage_taxonomy.** A 2-level topic tree (Overview / History / Architecture / Landscape / Heritage today). Each leaf points to one section. It is shown as a collapsible outline.
- **historical_scenes.** 7 procedural SVG illustrations, drawn with code helpers (sky, hills, paddies, houses, people). Each section maps to one scene, and a scene can serve several sections.
- **section (selection categorical).** The id of the chosen taxonomy leaf. Clicking a scene thumbnail also selects that scene's section.
- **tool_1 select.** A deterministic lookup of section text and scene by id.
- **narration.** 90–140 words in the second person ("Imagine you are standing…"), from a "village guide" persona, using only facts in the section text. It is generated when a section is first selected and cached per section. "Narrate again" regenerates it.
- **answer.** Grounded in the full knowledge text and under 150 words. It returns the ids of the sections it used, shown as "Sources". Q&A history is kept in the panel for the session.
- **authenticity_rules.** 6 rules (form, type, openings, setting, respect, history). Each has a list of `forbiddenTerms`, and code checks for them (`findViolations`). This enforces the rules where the prompt is produced:
  - `model1Modify` retries once with the violations listed and reports any that remain.
  - The UI blocks confirmation while violations remain or while there are unchecked edits.
  - `tool2Compose` refuses prompts that still contain violations.
- **diaolou_rendering.** A hand-written SVG of a residential diaolou: plain five-storey shaft, steel-shuttered windows and gun slits, cornice, arcaded loggia, corner turrets, balustrade, and a domed rooftop pavilion.
- **scene_settings.** Six fields (era, season, time of day, weather, style, viewpoint), each a fixed set of 4 options, chosen with chips. Defaults: 1920s / Summer / Sunset / Clear / Watercolour / From the paddy fields.
- **model_1 match → category_descriptions\*.** The model maps the idea and settings onto 6 fixed categories (Landscape, Architecture, People and activity, Light and atmosphere, Composition, Artistic style), one sentence each. Code restricts the output to these categories and keeps them in this order.
- **model_1 expand.** Turns the descriptions into one image prompt of 70–120 words.
- **model_1 modify.** An "authenticity reviewer" persona revises the prompt as little as possible and returns `changes` ({ruleId, note}). The notes are shown under the prompt. The same function serves process 4 (prompt_2 → prompt_1).
- **match → expand → modify** run as one chain from a single "Develop prompt" button, because the design puts no human step between them. Each result appears as soon as it arrives.
- **confirmation.** The "Confirm & render" button. It is disabled while the prompt has unchecked edits or violations. The user also chooses the number of images (1–4, default 3), which goes into `synthesis_request.count`.
- **tool_2 compose → synthesis_request.** A record with {prompt, settings, rules, renderingId, count, random seeds, canvas 960×600}. It can be viewed in a collapsible "Synthesis request" panel.
- **model_2 modify → images\*.** No image-generation model is available (Claude CLI only), so model_2 is an "SVG illustrator". It returns JSON with `defs`, `background`, `foreground`, tower placement (x, y, scale) and a colour wash (tint and strength). Code then builds the final SVG:
  - The diaolou drawing is inserted verbatim, so the model can only change its context, position, size and light. That is my reading of "modify the rendering" under the authenticity rules.
  - Model SVG is sanitised: no scripts, event handlers, external hrefs or `<image>`/`<use>`.
  - Placement is clamped.
  - One CLI call runs per image, all in parallel, each with a different "variation" brief. Failed calls are dropped if at least one image succeeds.
- **Loop in process 3 (human modify → idea_1).** "↺ Revise idea" opens the settings and idea form again, pre-filled from the current round.
  - Every round (settings, idea, descriptions, draft, all prompt versions, request, images) is kept in a Rounds sidebar and in localStorage (last 12).
  - "Render again" inside a round replaces that round's images.
- **Loop in process 4.** Prompt versions from each re-check are kept and listed under "earlier version(s)".
- **saved_image.** "Save to gallery" stores the image with its prompt, settings and timestamp in `data/gallery.json`. The Gallery tab can download an image as SVG or remove it.

## Stack and technical choices
- Vite + React 19 + TypeScript frontend. Express backend run with `tsx`. zod validates API inputs and model outputs. vitest covers the deterministic steps. No CSS framework and no state library (React state plus localStorage).
- Provider: `callModel()` in `server/llm.ts` spawns `claude -p --output-format json --model <m> --tools "" --no-session-persistence --system-prompt … --json-schema …`.
  - The user prompt goes in on stdin, with `CLAUDECODE` deleted from the environment.
  - It reads `structured_output` and falls back to extracting JSON from `result`.
  - Output is validated with zod and retried once on failure.
  - model_1 and model_2 are separate roles with separate system prompts and env-configurable models (`MODEL_1`, `MODEL_2`, both default `sonnet`).
- There is no streaming. Loading states are skeletons, a spinner per stage, and "Painting…" placeholders.
- Each prompt receives only the representations in the state before its step. For example, match, expand and modify get the heritage knowledge, rules, a text description of the rendering, the settings and the idea. model_2 gets only the synthesis request and the rendering.

## Layout and styling
- Top bar with three tabs: "Explore & Ask", "Create a scene", "Gallery". The Create tab stays mounted, so work in progress survives tab switches.
- Explore uses 3 columns: topic tree with scene thumbnails | scene, section text and narration card | Ask panel. Processes 1 and 2 share `heritage_knowledge`, so they sit side by side.
- Create uses 3 columns: base rendering and rules (fixed context) | staged workspace (1 descriptions, 2 draft, 3 editable checked prompt, 4 images) | rounds history.
- Warm paper palette (#f4efe6), a lacquer-red accent, jade for the setting chips, and Georgia serif for headings and narration.

## Verification
- `npm run typecheck`, `npm run build` and `npm test` (7 tests) pass.
- I tested every transformation through the API with real CLI calls:
  - select (tool_1), narrate, ask, match, expand, modify (it removed an injected "castle gate" and "neon sign"), compose, and render (2 images in about 60 s).
  - I saved one gallery item, viewed it, and removed it afterwards.
- I wired the UI flows but did not click through them in a browser.

## Did the design remind me of a published system?
I don't recognise a specific paper or system from this design, and I didn't find or consult one. The general shape (heritage knowledge, narrated historical scenes, Q&A, and a rule-constrained text-to-image pipeline that keeps a heritage building fixed) resembles several CHI/CSCW-style "generative AI for cultural heritage" prototypes I know of in general terms. I can't name one with confidence.

Two choices come partly from general prior knowledge rather than the design:
- **Fixed description categories** (style, atmosphere and so on) as the output of `model_1 match` echo category-based prompt-building tools such as Opal (Liu et al., news illustration: keywords → tones → styles → prompts). That is where the "Light and atmosphere" and "Artistic style" categories came from.
- **The heritage facts** (Yinglong Lou, Ruishi Lou, the 2007 UNESCO inscription, the zhonglou/julou/genglou types, qiaopi remittances) come from my general knowledge of Kaiping, not from any source system.
