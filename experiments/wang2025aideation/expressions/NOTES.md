# NOTES — decisions the design did not determine

The design gives seven expressions and nothing else: no goal, no system or process descriptions, no representation
descriptions, no references, no images. Everything below was my choice.

## Interpretation of the system

- **Purpose.** I read it as a visual ideation / concept-sketching tool for designers, with a storyboard flavour
  (because of "next scene"). The app is called "Idea Studio".
- **creative_scores (instruction numeric \*)** were the hardest to read. I made them a list of integers 1–10, one per
  candidate to generate: the number of scores sets the number of candidates, and each candidate is written at its
  score (1 = conventional, 10 = radical). Default `[3, 6, 9]`, 1–6 sliders, enforced on the server. The versions
  `creative_scores_1…5` became one shared slider panel whose current values are captured when each process starts.
  The design doesn't say whether each process should have its own panel.
- **Keywords** are 3–6 short phrases per description. The server checks that each one appears word for word in its
  description, because the design marks this step `extract`, not `generate`. If none survive, simple word-based
  keywords are used instead.
- **Visual output (model_4).** No image-generation model is available through the Claude CLI, so model_4 writes an
  SVG illustration (512×384) from the description and keywords. The server cleans it (removes scripts, event
  handlers, foreignObject and external references) and serves it with a strict CSP.
- **model_1 translate** reads images through the CLI's `Read` tool (it's the only tool enabled for that call). I used
  one model role for both the uploaded input image and the downloaded reference image, as the design does, with a
  slightly different prompt focus for references (form, material, colour, texture).
- **model_5 modify** ("combine") rewrites the current idea so that the selected keyword's aspect takes inspiration
  from the reference caption. Higher scores let the reference influence more of the image.
- **model_6 modify** revises the idea description according to the refinement instruction and keeps everything else.
- **model_2 in process 7** generates the *next* scene, continuous with the current one in characters, setting and
  style. The current image is not sent: the design drops `idea_1` from the state before the model step.
- **[tool execute]** is a keyword search on Wikimedia Commons (bitmap files only, 12 results, 400 px thumbnails).
  It's free and needs no key. Only the clicked keyword is sent. The chosen reference is downloaded (Wikimedia hosts
  only) so model_1 can look at it.
- **Loops (5 and 6).** Clicking a candidate from a blend or refine batch makes it the current idea. Every earlier
  idea stays in an "Idea history" strip and can be restored. After a blend, the search keyword and reference images
  stay visible, because the loop's end state contains them. After a refine or any other selection, they're cleared.
- **Selection from processes 2 and 7 (deviation).** The design only connects process 3 to process 1's gallery, which
  would leave the galleries of processes 2 and 7 as dead ends. I made their cards selectable too, using the same
  `[human select]`. The same goes for the cards from 5 and 6, which the design does say.
- **Process 2** reuses the same design instruction field as process 1, plus an image upload, and has its own
  "Generate from image" button. The image caption is shown in the batch header so the user can review it.

## Generative-output handling (`~`)

- The browser runs the pipeline one step at a time (caption → descriptions → keywords → images), so intermediate
  results show up with stage labels and spinners. Images are drawn in parallel and appear as each one finishes.
- "↻ Regenerate" on each batch reruns it from the description step with the same inputs (the caption is kept).
  "↻ redraw" on each card reruns only model_4.
- Errors are shown inside the batch. If there are too few descriptions, the step is retried once, and so is invalid
  SVG.

## Stack, layout, styling

- Node 20, a zero-dependency `http` server, and a static vanilla-JS ES-module front end with no build step.
  Tests use `node --test`, with a mock provider selected by `MOCK_MODEL=1`.
- Provider: `callModel()` in `server/provider.js` spawns `claude -p --output-format json --json-schema <schema>
  --no-session-persistence --model <alias> --system-prompt …` with `CLAUDECODE` removed, and reads
  `structured_output`. Models: haiku for model_3 and sonnet for the rest (each can be changed with an env var).
  Timeout 240 s.
- Persistence: image files go in `data/` (images, uploads, refs) and session state goes in browser localStorage.
  "New session" clears it.
- Layout: three columns. Left is Start (instruction, image, scores, buttons). The centre shows candidate batches,
  newest first, each tagged with its process. Right is Current idea (image, description, keyword chips, reference
  grid, Refine form, Next-scene form, history). It switches to a single column below 1100 px.
- Styling: neutral warm-grey background, white panels, indigo accent for generation and teal for image-based
  generation, 4:3 cards.
- Data formats: the API is JSON. Model outputs are `{descriptions: string[]}`, `{keywords: string[][]}`,
  `{svg: string}` and `{caption: string}`. Batch items are `{description, score, keywords, image}`.
- The prompts live in `server/models.js`, one function per model operation.

## Did the design remind me of a published system?

Somewhat. The structure (descriptions, then keywords, then images; clicking a keyword to search reference images and
blending a reference back into an idea; text refinement) reminded me of keyword- and reference-driven visual ideation
tools from HCI research, such as **CreativeConnect** (Choi et al., CHI 2024), which helps designers find, recombine
and extend reference images through keywords. "Next scene" also suggested storyboarding tools generally. I'm not
confident about any specific system, and I didn't look anything up.

What came from that vague familiarity rather than from the design:

- Showing keywords as clickable chips that start a reference search, and treating "combine" as blending a reference
  into one aspect of the idea (the selected keyword) rather than merging whole images.
- Calling it a designer's ideation tool in the first place.

What did *not* come from it: the meaning of creative scores (one score per candidate), the SVG sketches, the
Wikimedia search, and the layout. I made all of these up to fit the expressions and the constraints of this
environment.
