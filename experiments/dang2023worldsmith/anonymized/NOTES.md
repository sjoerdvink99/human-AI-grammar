# NOTES — decisions the design did not determine

The design (`design.json`, "System X") gives ten process expressions and their connections. Its goal, description, process
names and descriptions, representation descriptions, references and images are all empty. Everything below is therefore my choice.

## Interpretation of the representations
- **Domain:** an image-creation tool. I inferred this from `visual` artifacts produced by `[model generate]~` from `instruction language`, plus spatial selections on images.
- **r1** text prompt. **r2*** candidate images. **r3** the "working image". It is the main artifact, and the versions r3_1…r3_4 are kept as a clickable version strip for revert.
- **r4/r5 (P2)**: "[human generate] a visual" became a **sketch pad** with an upload alternative. P3 reuses the same component for r5_2, labeled a "reference".
- **r7** (P2 result) and **r15** (P6 selection) are terminal in the design. r7 is shown as a "Result" with download. r15 is simply the selected graph node.
- **r8*/r9*/r10*** (P4): a list of instructions, one rectangle per instruction, and a tool that turns rectangles into integer boxes in 512×512 coordinates plus a phrase such as "upper-left, about 12% of the image".
- **r12**: a tree with prompt nodes as roots and image nodes as children. **r13** is the selected node id.
- **P6 vs P7**: P6 edits the node's prompt and *modifies the node's image*. P7 writes a *new instruction* and *generates* from it, using the prompt lineage in r12 as context, without the node's image. I drew this distinction from `modify` versus `generate`.
- **r18**: picked with a "⧉ blend" button on any graph image node. A plain click on a node already means select + extract (P6), which would replace the working image, so r18 needed its own control.
- **r19**: an SVG composite that nests r3 and r18 at a user-placed box. **r20** is a rectangle, pre-filled around the pasted image. **r21** is free text, with a default of "blend naturally".
- **r23***: other images chosen from the working image, the latest generations, graph images, or an upload/sketch. **r24*** are the elements placed on the layout. **r25** holds each element's box and an optional note, in a back-to-front order. **r27** is the translated box spec. **r28** is a single composed image, with all versions kept for comparison (P10).
- r28 and r7 do not feed back into the working image because the design has no such step.

## Model and prompts
- Provider: `claude -p --output-format json --model sonnet --system-prompt … --no-session-persistence --tools ""`, with `CLAUDECODE` removed from the environment. When a raster image is part of the input, `--tools Read --allowedTools Read --add-dir <tmpdir>` is used and the prompt names the file path. All of this sits behind `callModel()` in `server/provider.ts`.
- **Images are SVG.** The CLI cannot output raster images, so the model "draws" SVG code. The model receives SVG inputs as source text, so edits can preserve untouched elements. It receives raster uploads by reading the file.
- One shared system prompt sets the SVG output rules: a single document, 512×512 viewBox, no scripts or external refs, about 25 KB or less. Each operation has its own user prompt (8 total) in `server/operations.ts`.
- Diversity within a collection: each candidate is a separate parallel call with a different "variation hint" (faithful / bold / minimal / atmospheric).
- Validation: the first `<svg>…</svg>` is extracted from the reply. Scripts, `foreignObject`, event handlers, external hrefs and `url()` refs are stripped, and the root size and viewBox are normalized. The output is rejected if it has no drawable elements. One retry on invalid output; failures show per slot.
- Default model alias `sonnet` (env `CLAUDE_MODEL`). Timeout 240 s per call.

## Interaction and layout
- Three top-level modes: **Workspace** (P1, P3, P4, P5–P8), **Sketch to image** (P2), **Scene composer** (P9–P10).
- Workspace has three columns: prompt + generations (left), working image with edit tabs and version strip (center), exploration graph + node inspector (right).
- Candidate collections show striped placeholders with spinners that fill in as each call finishes, an enlarge modal, and a "Use this / Choose" button. A failure is shown per slot.
- The candidate count is user-selectable (1–4). Defaults: 3, or 2 in the graph to keep the tree readable.
- Spatial selections are rectangles drawn by dragging. Boxes move by dragging and resize with a corner handle. Brushes and lassos were not implemented.
- The graph uses a custom left-to-right tidy tree layout with SVG bezier links and thumbnail nodes. Prompt nodes are yellow cards. The node being expanded pulses while candidates are drawn.
- "Earlier prompts" (r1 history) are collapsible and clickable to restore.
- Labels such as P1…P10 appear as small tags so each control can be traced to the design.
- Styling: plain CSS with a light neutral background, white panels, and a single blue accent. No UI framework.

## Data and persistence
- `Visual = {kind:'svg', svg} | {kind:'raster', dataUrl}`. Rectangles are in 512×512 image coordinates.
- The whole app state is saved as JSON to `data/state.json` through `PUT /api/state` (debounced 600 ms) and loaded on start. Single user, no auth.
- Uploads: PNG/JPEG/WebP/GIF up to 8 MB, or SVG (sanitized).

## Libraries
- React 19 + Vite + TypeScript, Express 5, tsx, vitest. No state, graph, or canvas libraries.

## Verification performed
- `npm run typecheck`, `npm test` (7 tests for graph/translate/overlay/SVG tools), and `npm run build` all pass.
- Every model operation was called against the real CLI and returned valid SVG in 20–50 s. The raster reference path via the Read tool also works: the output adopted the reference's palette.
- Headless-browser walkthrough: P1→P5 (graph grew by 2 nodes), P6 node select/extract, P7 branch (graph grew), P2 sketch → choose, P4 rectangle drawing + translation, P8 placement + "Fix composite", and P9 layout setup all worked with no page errors. The P3, P4, P6, P8 and P9 model calls were exercised through the API rather than by clicking their buttons in the browser.

## Did the design remind me of a published system?
Partly. The design is a combination of patterns rather than a clear match to one system:
- The **exploration graph** of prompts and generated images (P5–P7), with selecting a node to continue from it, reminded me of graph- or tree-based generative image exploration tools such as **Promptify / DreamSheets-style** prompt exploration and especially **"GenQuery"**/**"Sensecape"**-like branching canvases. I am not confident of a single source.
- **Regional multi-instruction editing** (P4: several instructions, each tied to a drawn region, translated into masks) resembles regional-prompting interfaces and region-based editing in research prototypes such as **PromptCharm** and **"Collage Diffusion"**-like layered compositions.
- **P9/P10** (arrange several images on a layout canvas, describe the scene, compose, then rearrange and recompose) reminded me of **Collage Diffusion** and layout-to-image systems (GLIGEN-style box-conditioned generation).
- Together, the reference-image editing, sketch-to-image, blend-and-harmonize and scene composition read most like a **creative design-ideation tool for designers** that combines text-to-image, image-to-image and inpainting, such as **DesignPrompt** or **GenQuery** from the HCI literature.

**Choices that came from that prior knowledge rather than from the design:**
- Treating r10/r27 as "region boxes plus location text" instead of pixel masks comes from regional prompting and box-conditioned layout-to-image (GLIGEN-style). The design only says `[tool translate]` into `selection spatial`.
- Interpreting P8 as "paste an image, then harmonize a region" (inpainting-based blending) comes from familiarity with inpainting workflows.
- Interpreting P5–P7 as a left-to-right tree of prompt and image nodes, where clicking a node restores its prompt and image, comes from branching-exploration tools.
- Interpreting P2's `[human generate]` visual as a **sketch** comes from sketch-to-image (ControlNet-style scribble) workflows.

Everything else (SVG as the image medium, layout, styling, prompts, persistence) came from the design's structure and the constraint that only the Claude Code CLI is available.
