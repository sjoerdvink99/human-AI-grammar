# NOTES: decisions the design did not determine

`design.json` gives seven process expressions and nothing else. It has no name beyond "System X", no goal, no
description, no representation descriptions, no references and no images. The identifiers are opaque (`r1` … `r38`).
So almost everything below the level of "which typed steps exist, in what order" was my decision.

## Domain and meaning of representations

- **Overall purpose.** I read the design as a *visual concept studio*. A brief becomes terms, then scored terms, then
  subject and metaphor selections, then ideas. An idea is developed into a concept, then a scene, then image prompts,
  then an image with a caption, and the image goes through an edit loop and gets post copy. There is an image-remix
  entry point (process 5) and a document-to-profile entry point (processes 6–7). The design itself says none of this.
- **r1** creative brief. **r2** candidate-term record. **r3** relevance score and **r4** visual concreteness score, per term.
  **r5** "subject" terms and **r6** "visual metaphor" terms. The two parallel `selection record`s after two
  numeric labels suggested a subject/source-domain blend.
- **r7*** six one-sentence concept ideas. **r9** concept paragraph. **r10** illustrator-ready scene description.
- **r11** style/direction notes. **r12** positive image prompt and **r13** negative prompt. The two instruction outputs
  of one translate step looked like the usual prompt/negative-prompt pair.
- **r14** generated image. **r15** caption written by an image describer (`model_8`).
- **r16** edit request, **r17** elaborated edit, and **r18** an edit type from a fixed set I chose:
  `add, remove, recolor, restyle, reposition, replace`. **r19** precise editor instruction.
- **r20** copy request and **r21*** four post-copy options.
- **r22** uploaded image, **r23** what to do with it, **r24** description, **r25*** edit ideas, and **r30** the edited image.
- **r31** pasted source document. **r32** a `Profile {name, summary, audience, values[], tone, keywords[], palette[]}`.
- **r33** request against the profile, **r34** term record (request + profile keywords/values), **r35** focus terms,
  **r36*** ideas, and **r38** an expanded concept brief.
- `tool_1 extract` is the same deterministic function in processes 1, 5 and 7. It extracts unigrams and
  adjacent-content-word bigrams with a stop-word list, ranked by frequency and capped at 24. In process 7 it merges in
  the profile's keywords and values, because r32 is part of its input state.

## Model / provider

- Every model step runs through `callModel()` in `server/llm.ts`. It spawns `claude -p --output-format json` with
  `CLAUDECODE` deleted from the environment, the role prompt passed via `--append-system-prompt`, and the task prompt
  on stdin. Built-in tools are disabled (`--tools ""`) except when the model needs to see a raster image. Then it gets
  `--tools Read --allowedTools Read`, with cwd set to the upload temp directory.
- Model roles `model_1` … `model_8` each have one system prompt (`server/roles.ts`). The design gives the same role
  instance several operations, for example `model_4` both selects and translates. Those operations share the system
  prompt and have separate task prompts. I treated `model_3 generate` (copy) and `model_3 expand` as the same "art
  director / writer" role.
- **No image model is available.** So `model_6 generate` and `model_7 modify` write and edit **SVG**. An uploaded
  raster becomes an SVG with a locked `<image id="base">` layer. Its base64 is replaced by a placeholder before the
  prompt is sent and restored afterwards, and the model must keep it. Edits on photos are therefore overlays, filters
  and added shapes, not pixel edits. This is the biggest departure from what a real image-generation system would do.
- `model_8 translate` (image → text) receives the SVG source for generated images. For uploads it gets the raster file
  path and reads it with the Read tool.
- Structured outputs: prompts ask for JSON only. The server extracts JSON (fence-tolerant), validates it, and retries
  once with the validation error appended. Validation enforces scores clamped to [0,1] for *every* term, selections
  limited to terms in the record they select from, subject and metaphor not overlapping, edit type from the fixed set,
  hex-only palette colours, and minimum lengths. SVG output is sanitised (scripts, foreignObject, event handlers and
  `javascript:` hrefs are stripped; viewBox and xmlns are added when missing). Images render via `<img>` data URLs, so
  no script inside them can run.
- Prompt contents follow the rule "built only from the preceding state". In process 5, for example, `model_1 select`
  does not see the instruction r23, because r23 is not in that state. The plan lists the exact inputs of each step.
- Fixed counts: 6 ideas, 6 edit ideas, 4 copy options, and word ranges for each expansion. All are my choices.
- Timeouts are 240 s for text steps and 600 s for SVG steps. A measured `model_7 modify` on a detailed SVG took about 250 s.

## Interaction design

- Three tabs, one per entry point: "Brief → Image" (processes 1–4), "Remix an image" (5) and "Profile ideas" (6–7).
  The tabs stay mounted, so switching keeps state.
- Each flow is a vertical stack of **step cards**. Each card is labelled with the grammar operation (e.g.
  `[model_1 assign]`), what it produces (`→ r3 relevance + r4 concreteness`), a spinner, any error, and
  **Regenerate/Retry**, which re-runs from that step onward with the same inputs.
- **Automatic chaining:** consecutive non-human steps run automatically, and every human step stops the chain. One
  button runs all of process 1. Picking an idea runs `model_2 expand` and then `model_3 expand`, then waits for the
  style notes. "Render image" runs translate, generate and describe. Submitting an edit runs all four edit steps.
- r2 + r3 + r4 are shown as one table with bar cells. Selected terms are coloured by selection (orange for subject,
  green for metaphor).
- r18/r28 is shown as the full fixed set of chips, with the model's choice highlighted.
- Edit loop (process 3): edits apply to the version currently shown. Every result is appended as a new version of r14.
  A version strip allows revert by selecting a version, there is a side-by-side "compare with previous" toggle, and
  each version records its request and edit type. The button reads "Edit again" after the first round. The loop has no
  stop condition beyond the user stopping.
- r15 (caption) is produced once, from the first render in process 2, as the design has it. After edits, the copy
  panel notes that the caption describes v1. Process 4 uses the image currently shown plus r15.
- Process 5 shows the original and the result side by side. Its edit chain reuses the same `EditPipeline` component
  as process 3.
- Process 6 profiles are saved to `localStorage` and can be chosen or deleted. The design has no human modify step,
  so r32 is shown read-only.
- Process 7's output r38 is shown as text with a copy button. It is not connected to the image flow, because the design
  has no connection there.
- Uploads: PNG, JPEG, WebP, GIF and SVG. Rasters are downscaled client-side to at most 1024 px and stored as JPEG.
- Persistence: everything else is in memory. There is no server-side storage.

## Stack, layout, styling

- Vite + React 19 + TypeScript frontend, and Express 5 + TypeScript (tsx) backend with one POST endpoint per
  transformation. Tests use Vitest (tool_1, validators, SVG handling). No UI library.
- Two-column layout: steps on the left, a sticky image workspace on the right (edit loop and copy live there). It
  collapses to one column below 960 px.
- Light neutral palette with a blue accent, system font, monospace badges for grammar operations, and a
  checkerboard behind images.

## Verification performed

- `npm run typecheck`, `npm test` (11 tests) and `npm run build` pass.
- Every endpoint in all 7 processes was called in order against the live CLI, including a raster upload in process 5.
  Its base layer survived the edit.
- A headless Chromium session drove the UI through process 1, process 2 (including image render and caption) and into
  the process 4 panel, then opened the other two tabs. There were no page or console errors. Processes 3, 5, 6 and 7
  were checked through the API walkthrough, not by clicking through the UI.

## Did the design remind me of a published system?

Somewhat, but not of one specific system with confidence. The shape of process 1 reminded me of research on
**visual blends / visual metaphors for creative ideation**. Extracting concepts from a brief, scoring them, selecting
two term sets and generating blend ideas looks like that work: Chilton et al.'s *VisiBlends* and *VisiFit*, and
*PopBlends* (Wang et al., CHI 2023), which suggests conceptual blends of two concepts with LLM and knowledge-base
associations. Image generation, editing and caption/copy writing also suggested recent LLM + text-to-image tools for
ad or social-media creative, but I can't name one that matches all seven processes.

Choices that came from that association rather than from the design:

- Naming r5/r6 as **subject** vs **visual metaphor** terms, and asking `model_2` for ideas that *blend* them.
- Defining r4 as **visual concreteness** ("how drawable"). Blending work emphasises picking concrete, iconic visual
  representatives. Relevance for r3 is a generic choice.
- The overall framing as a creative/advertising concept tool, including the profile flow as a "brand profile" and
  post copy in process 4.
- The prompt/negative-prompt reading of r12/r13 comes from general text-to-image practice (Stable Diffusion-style
  tooling), not from any specific paper.

I did not look up any system online or elsewhere on disk. Everything else (edit-type set, SVG-as-image, UI, counts,
prompts) is my own default.
