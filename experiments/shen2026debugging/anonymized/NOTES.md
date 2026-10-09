# NOTES — decisions the design did not determine

`design.json` contains only the five expressions. The goal, the system and process descriptions, the representation descriptions, the references and the images are all empty, and every identifier is opaque (`r1` … `r20`). Everything below the level of "which steps exist, which actor does them, and which typed representations flow between them" was chosen by me.

## Domain and meaning of each representation
- **Domain: generating web UI pages (HTML/CSS).** The design has a formal artifact that a tool *executes* into a visual artifact plus a record, and spatial instructions marked on a chosen visual. That fits "code rendered to a screenshot" well, and HTML gives the richest result that is still self-contained. Other domains that would fit the same structure: visualization code (Vega-Lite, matplotlib), SVG, and CAD (OpenSCAD).
- r1 = the user's request; r2 = optional existing HTML; r3* = uploaded reference images; r4 = a 120–250-word design brief.
- r5* = 4–7 one-sentence "design aspects"; r6* = UI patterns from a local library that match the aspects; r7* = variant concepts (title + 60–120 words).
- r8*/r16* = complete HTML documents; r9*/r17* = full-page PNG screenshots.
- r12 = rectangles in page pixels; r13 = a free-text comment; r14 = a 50–150-word revision instruction.
- r15 = JSON record `{brief, revision, revisionHistory, regions, baseCode, round, createdAt}`. Accumulating `revisionHistory` across rounds was my addition, so later rounds keep earlier intent.
- r20 = render report: ok flag, console errors, blocked network requests, page size, element count, horizontal overflow, images without alt text, render time.

## Tools
- **tool_1 match**: deterministic TF-IDF cosine retrieval over a hand-written library of 38 UI/style patterns (`lib/patterns.js`). It returns up to 2 patterns per aspect with a score above 0.05, deduplicated. I wrote both the library contents and the thresholds.
- **tool_2 execute**: Playwright headless Chromium with a 1280×800 viewport. It takes a full-page screenshot capped at 4000px and blocks all network requests except `data:`, so generated pages must be self-contained. The prompt enforces this, and the report flags any blocked requests.
- **tool_3 compose**: deterministic record assembly with validation (brief, code and revision must all be non-empty).
- The design gives the model in process 3 r11 and r12 together. To make that concrete, the server draws the rectangles onto a copy of the screenshot (`lib/annotate.js`) and sends both the annotated image and the numeric coordinates. I treated this as preparing the model's input, not as a new step.

## Model calls
- Provider: the local `claude -p --output-format json --json-schema <schema>` CLI, run with `CLAUDECODE` unset, all behind `callModel()`. Models see images through the CLI's `Read` tool only. Text-only calls get `--tools ""`.
- model_1 and model_2 are separate system prompts: a design analyst for translation, and a designer/front-end engineer. Both use the CLI default model unless `MODEL_1` / `MODEL_2` are set.
- Prompts are in `lib/steps.js`, one per operation. Each prompt is built only from the preceding state: the brief r4 in round 1, the record r15 in later rounds. The word counts, the 4–7 aspects, "clearly different" concepts and the HTML rules (no external resources, no lorem ipsum, alt text, 1280px) are my choices.
- Validation: JSON-schema structured output, plus checks in code: non-empty brief and revision, at least 2 aspects, at most N concepts, and generated code must be an HTML document (code fences are stripped).
- The number of variants per round is 3 (`N_VARIANTS`). Code generation for the concepts runs in parallel, and each card renders as soon as its own code is ready.

## Interaction and layout
- Single page with three stacked panels: **1 Brief** (process 1), **2 Design rounds** (processes 2 and 4) and **3 Selected design** (processes 3, 4 and 5).
- Processes 2 and 4 start automatically: on **Generate designs** after the human edits the brief, and on **Start next round** after the human edits the revision. A pipeline strip shows which step is running. The aspects, patterns and concepts are shown in three columns above the gallery, so the intermediate collections are visible.
- Rounds are kept as tabs so earlier rounds can be compared. Selecting a card from any round opens the workspace.
- `~` handling: spinners on each step and each card; **Regenerate** on each card; **Retry round** on failure; errors shown as toasts. The brief (r4) and the revision (r14) are editable textareas, which are the review points before anything is committed.
- Spatial input: drag to draw red rectangles, click a rectangle to delete it, numbered labels.
- Process 5 lives in an **Edit code** tab: a plain monospace textarea (Tab inserts spaces, Cmd/Ctrl+Enter runs) with no syntax highlighting library. **Run** re-renders and updates the selected design's screenshot and report, so later feedback uses the edited code. **Revert to generated** restores r10_1. The initial r20 reuses the report from when the variant was first rendered, because it comes from the same execution.
- Styling: neutral light UI, system fonts, one blue accent. No CSS framework.

## Stack and data
- Node 20, Express, multer for uploads, Playwright. Vanilla JS frontend with no build step.
- No database. Session state lives in the browser. Uploaded images and screenshots are files in `data/`, served at `/data`.
- Tests: `node --test` on the deterministic tools. The model steps were checked once end to end against the real CLI. A full round with 2 variants took about 2.5 minutes, mostly HTML generation.

## Did the design remind me of a specific published system?
Not one I can name with confidence. The overall shape is a multimodal request translated into a prompt, a fan-out of candidates through retrieval, composition and code generation, rendering, selection, region-plus-comment feedback, and a revision loop. That matches a general family of generative UI and design-exploration tools, both research prototypes and commercial products such as text-to-UI generators. It equally matches visualization-authoring systems, so I cannot attribute it to one paper.

What came from that general background knowledge rather than from the design:
- reading the formal/visual pair as **HTML rendered to screenshots**;
- reading `tool_1 match` as **retrieval from a library of UI design patterns**;
- the content of that pattern library;
- drawing **red numbered boxes** on the screenshot for the vision model;
- the render report fields (console errors, overflow, missing alt text), which are typical front-end lint and QA checks.
