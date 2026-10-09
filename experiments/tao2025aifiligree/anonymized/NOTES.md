# NOTES — decisions the design did not determine

The design contains only three bare expressions with opaque identifiers (`r1`…`r10`): no goal, no
description, no process descriptions, no representation descriptions, no references, no images. Almost
everything about *what* the system is for was therefore my choice.

## Interpretation

| open question | choice |
|---|---|
| What the system is | An image-making studio. The shape — prompt + parameter record → collection of visuals → pick one; image + prompt + number → image; select a region on an image + instruction → modify the image, repeat — reads as text-to-image, image-to-image with a strength, and region inpainting. |
| r1 | Free-text image prompt. |
| r2 (instruction record) | `GenerationSettings { style, aspectRatio, palette, count }`, each from a fixed set (6 styles, 4 aspect ratios, 6 palettes, count 1–6), validated server-side. |
| r3 (artifact visual)* | 1–6 SVG candidates, each with a model-written title. |
| r4 | The picked candidate. |
| r5 | Reference image. Design gives no source and no link to process 1; I let it come from r4 ("Use as reference →") or from an uploaded `.svg`. No step added. |
| r6 | Free-text prompt for the new image. |
| r7 (instruction numeric) | "Strength" 0–1 (step 0.05, default 0.5): how far the result may depart from the reference. Passed to the model both as the number and as one of four verbal guidance bands. |
| r8 | The generated image, versioned by the edit loop. |
| r9 (selection spatial) | One axis-aligned rectangle in viewBox coordinates. (Not a brush mask / lasso / multiple regions.) |
| r10 | Free-text edit instruction for the region. |
| Process 3 loop end | Open-ended: the user stops whenever they want. Every version is kept in a history list with revert (click thumbnail) and side-by-side compare; editing from an older version appends a new version rather than discarding later ones. |
| Process 2 re-run | Generating again from Reference starts a new r8 lineage (history reset). |
| Process 1 re-run | "Regenerate" replaces the candidate set; the chosen image (r4) stays until a new one is chosen. |

## Model / provider

| decision | choice |
|---|---|
| Provider | Local Claude Code CLI, all calls through `callModel()` (`src/server/model.ts`): `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … --json-schema …`, prompt on stdin, `CLAUDECODE` removed from the env, run in a temporary empty cwd so project files/CLAUDE.md are not picked up. Optional `SYSTEMX_MODEL` env var. |
| Visual medium | SVG markup written by the model (Claude can't produce raster images). Rendered via `<img src="data:image/svg+xml…">`, which also prevents script execution. |
| Output format | JSON schema `{ title, svg }`, read from `structured_output` with a fallback to parsing `result`. |
| Validation of `~` outputs | `checkSvg()`: must contain `<svg>…</svg>`, be well-formed XML (fast-xml-parser), no `script/style/image/use/foreignObject/iframe/object/embed`, no `on*` handlers, no external `href`/`url()`; size ≤ 400 KB; root width/height/viewBox forced to the requested canvas. One retry with the validation error appended to the prompt. |
| Candidates | N independent parallel calls (one per candidate, each told "candidate #i of N, make a distinct interpretation"), not one call returning N. Partial failures are reported as a warning; the request fails only if all fail. |
| Distinct model roles | Three system prompts: illustrator (generate), reference-guided illustrator (generate from reference), local editor (modify). |
| Region enforcement | The "only inside the selection" constraint is enforced in code, not only in the prompt: `compositeRegion()` layers the model's full edited SVG over the previous version, clipped to the rectangle, so pixels outside r9 are guaranteed unchanged. IDs of each nested layer are prefixed to avoid clashes. Consequence: SVGs grow with each edit (nested layers). |
| Canvas sizes | 1:1 → 512×512, 4:3 → 640×480, 3:4 → 480×640, 16:9 → 768×432. |
| Prompts | See `src/server/operations.ts` (`buildGeneratePrompt`, `buildReferencePrompt`, `strengthGuidance`, `buildModifyPrompt`, and the `SVG_RULES` block). |
| Cancel | Client-side abort only; the server-side CLI process keeps running to completion (result discarded). |

## Stack, layout, styling

| decision | choice |
|---|---|
| Stack | One npm package: Vite + React 19 + TypeScript client, Express server run with `tsx`, `fast-xml-parser` for SVG checks, `vitest` tests, `concurrently` for `npm run dev`. No state library (React `useState` in `App.tsx`). |
| Persistence | None; session state in the browser only. Download SVG button on the edit view. |
| Layout | Header with three pill tabs (① Generate, ② Reference, ③ Edit region — Edit disabled until an r8 exists). Each mode is a two-column split: 340 px controls panel on the left, main canvas/gallery on the right. Views stay mounted so inputs survive tab switches. |
| Generate view | Prompt textarea; toggle-button groups for style/aspect/palette; slider for count; candidate gallery as a responsive grid; click to highlight, "Choose this image" (or double-click) to select; chosen image shown below with "Use as reference →". |
| Reference view | Reference thumbnail + upload link; prompt; strength slider labelled "close to reference ↔ free"; result shown side-by-side with the reference; "Edit a region →". |
| Edit view | Crosshair drag rectangle (dashed blue, translucent fill) on the image; instruction textarea disabled until a region exists; history list with thumbnails, revert, compare. |
| Loading | Spinner + elapsed seconds + Cancel for each generative step; inline red error box. |
| Styling | Hand-written CSS, light neutral background, white panels, single blue accent (#3b5bdb), system font. |
| Port | 8787 (server), 5173 (Vite dev, proxies `/api`). |

## Verification

`npm run typecheck`, `npm test` (10 tests), `npm run build` pass. All three processes exercised against
the real CLI via the HTTP API (2 candidates ~31 s; reference generation ~35 s; region edit ~44 s); the
rendered edit changed only the selected rectangle. The browser UI was built and served but not
click-tested with a browser automation tool.

## Did the design remind me of a published system?

Not of one specific system. With opaque identifiers there was nothing naming a system, and I did not
look anything up. The structure as a whole maps onto the standard **diffusion image-generation workflow**
as popularised by **Stable Diffusion tools such as the AUTOMATIC1111 web UI** (txt2img with a batch
of candidates, img2img with a "denoising strength" slider, and an inpainting tab where you mark a region
and give a prompt), and similar features in DALL·E 2's editor (select area → describe edit) and
Midjourney's grid-of-four → pick. Choices that came from that knowledge rather than from the design:

- Reading process 1/2/3 as txt2img / img2img / inpainting at all.
- Interpreting `r7: instruction numeric` as a 0–1 **strength** (img2img denoising strength) rather than,
  say, a seed, a number of outputs, or a similarity score; default 0.5.
- `r2` fields (style, aspect ratio, number of candidates) — typical generation-settings panels; default
  of **4 candidates** echoes Midjourney/DALL·E grids.
- Rectangular region selection and the compositing step that keeps outside pixels unchanged (inpainting
  with a mask) — and the "regenerate"/version-history affordances common in those tools.
- Separate tabs per mode, mirroring the txt2img / img2img / inpaint tabs of A1111-style UIs.

The SVG rendering, validation rules, prompt wording and visual styling are my own and not derived from any
of those systems.
