# NOTES — decisions the design did not determine

The design fixed the three processes, their steps, the actors and the representation descriptions. Everything below was my choice.

## Stack and infrastructure
- **Stack**: Node 20 with built-in `node:http` (no npm dependencies) and a static single page in vanilla JS ES modules with plain CSS. No build step, no framework.
- **Model provider**: `server/llm.js#callModel` shells out to `claude -p --output-format json --json-schema <schema> --tools "" --strict-mcp-config --system-prompt …`. `CLAUDECODE` is removed from the environment, cwd is the OS temp dir, and the prompt goes in on stdin. The parsed result is `structured_output`, with a fallback that pulls JSON out of the `result` text. The default model is the CLI's own; `CLAUDE_MODEL` overrides it. The timeout is 240 s.
- **model_2 (text-to-image)**: no image model is available, so `generateImage` asks Claude for a standalone 512×512 SVG and the code sanitises it (scripts, event handlers, foreignObject and external hrefs are stripped). It is one swappable function. This is the largest departure from the design's intent ("text-to-image generative model"). The output is vector clip-art, not raster images.
- **Persistence**: none. State lives in a browser-side object keyed by the design identifiers. A reload loses work.
- **Shared tools module**: the deterministic steps live in `public/lib/tools.js` and are imported by both server and browser, so process 2 re-ranks live without a server round trip.
- **Transport**: process 1 streams NDJSON events, one per representation, so each step shows pending, running, done or failed. Process 3 sends one HTTP request per material (at most 3 in parallel), so each material loads and regenerates on its own.
- **Tests**: `node --test` covers the tools and the CLI-output parser. `scripts/walkthrough.mjs` is a Playwright browser walkthrough that runs all three processes with real model calls.

## Data formats and semantics
- **analogy_settings**: `input_format` ∈ {`sentence`, `structured`} and `strategy` ∈ {`repetition`, `comparison`, `fraction`}. The design names "input format" and "analogy strategy" without giving their values, so I defined them:
  - `sentence`: a regex tool finds the first number, with thousand/million/billion multipliers, currency symbols and two-word units such as "square km". The detected quantity is shown before the run.
  - `structured`: explicit value and unit fields, with the sentence kept as context.
  - Strategies: repetition ("= N × object"), comparison (an object of similar magnitude) and fraction (a share of a larger whole). Each has its own guidance for choosing objects and its own target ratio.
- **few_shot_examples**: three hand-written examples per strategy in `data/few_shot_examples.json`.
- **analogy_objects**: `{id, name, value, unit, description, familiarity 1–5, concreteness 1–5}`. The model provides the two ratings because the ranking needs familiarity and concreteness and the design gives no other source for them.
- **The two model_1 modify steps on the objects**: I split "corrects their values and descriptions" into two steps:
  - v1→v2 fact-checks values and converts them to the data's unit.
  - v2→v3 rewrites descriptions and may adjust the ratings. Code locks the values so this step cannot change them.
- **calculated_analogies**: ratio = data / object value. The display form is "N", "N times", "P%" or "1/N", and numbers are rounded to 2 significant figures (with "million"/"billion" words).
- **analogy_sentences_1**: fixed English templates per relation.
- **Polish validation**: a polished sentence must still contain the calculated number. Otherwise the template sentence is kept and the UI notes that the polish was rejected.
- **ranking_scores**:
  - similarity = exp(−0.7·|log10(ratio/target)|), with target 10 for repetition, 1 for comparison and 0.25 for fraction. I read "similarity" as closeness in magnitude, not semantic similarity.
  - familiarity and concreteness = (rating−1)/4.
  - total = weighted mean, with weights normalised to sum to 1. Default weights are equal, and all-zero weights fall back to equal.
- **design_keywords**: `{visual_attributes[], objects[], backgrounds[]}`, each with 2–6 items requested and at most 10 kept, deduplicated.
- **Keyword selection defaults**: all visual attributes and objects are ticked, plus the first background.
- **image_prompts**: one prompt per selected object ("isolated, transparent background") and one per selected background ("fills the frame"). The selected visual attributes are joined into a style clause, and the theme is appended. If nothing is selected, a default flat-vector style is used.
- **illustration**: a 960×540 layered SVG scene, exported as SVG or 2× PNG.

## Layout, styling and interaction
- One scrolling page with three numbered panels and a step pill bar. Later panels stay greyed out until the earlier step produces their input.
- Process 1: inputs on the left; on the right, a pipeline list naming each step's actor, operation and identifier, plus a collapsible trace of every intermediate representation.
- Process 2: three weight sliders (0–1), and a ranked list where each row has a radio button, the sentence, three colour-coded score bars, a total out of 100 and a details disclosure (object, measurement, description, ratio). The chosen analogy goes into an editable textarea with a "Revert to original wording" button.
- Process 3: the theme shown as a tag with "Suggest again" (regenerate). Keyword chips have a checkbox, inline-editable text and remove (×), with an "add keyword" field per category. Materials appear in a gallery with per-item loading, Add to canvas, Regenerate and SVG download.
- **human compose**: the design says assembly happens "using external design software". I support that with the per-material SVG downloads, and I also built a minimal in-app composer so the flow can finish inside the app. The composer supports drag to move, a corner handle to resize, bring forward / send backward, flip, delete, canvas colour, a caption layer pre-filled with the chosen analogy (editable text, size, colour), and SVG/PNG export. Backgrounds are added full-bleed and placed at the bottom of the layer stack.
- Styling: neutral warm-grey background, white cards, one blue accent, system font.
- "Generate again" reruns process 1 with the current settings. Earlier runs are not kept, because no step compares them.

## Model prompts (summarised; full text in `server/pipeline.js` and `server/llm.js`)
- Shared system prompt for the analogy steps: "You help journalists and designers make numbers relatable through familiar comparisons. You are careful with facts and units. Answer only with the requested JSON."
- generateObjects: the tool-composed prompt asks for 8 familiar objects plus ids.
- correctValues: fact-check values, convert them to the exact unit, keep the ids.
- correctDescriptions: write one short sentence that is easy to picture, fix facts, adjust the ratings, and leave the values unchanged.
- polishSentences: one fluent sentence of at most 30 words that refers to what the number measures, keeps the number exactly, and adds no new numbers.
- recommendDesign: an "illustration art director" persona returns a theme in one sentence plus 4–6 visual attributes, 3–6 objects and 2–4 backgrounds.
- generateImage: an "SVG text-to-image generator". It uses viewBox 0 0 512 512, no scripts, fonts or external resources, a transparent background for objects and full coverage for backgrounds.

## Verification done
- Unit tests: 10/10 pass. Syntax check of all modules passes.
- Real browser walkthrough (Playwright with Chromium) using live Claude CLI calls:
  - Process 1 completed in about 35 s with all 9 steps marked done.
  - Process 2: moving the weight sliders reordered the list, and selecting and editing an analogy worked.
  - Process 3: theme and keywords arrived, 3 materials generated, the composer assembled them, and the PNG exported.
  - Every transformation in the design was reachable.
- One bug found and fixed in that walkthrough: background SVGs did not fill the canvas. Re-checked with a synthetic SVG only, not with a new full model run.

## Did the design remind me of a published system?
Yes, partly, though not of one specific system I could name with confidence. The goal of making measurements relatable through familiar comparisons reminded me of research on **concrete scales and re-expressing measurements**:
- Chevalier, Vuillemot & Gali, "Using Concrete Scales: A Practical Framework for Effective Visual Depiction of Complex Measures" (InfoVis 2013);
- Hullman, Kim et al., "Improving Comprehension of Measurements Using Concrete Re-expression Strategies" (CHI 2016).

The full pipeline here (an LLM proposing objects, then correction, calculation, polishing, weighted ranking by similarity/familiarity/concreteness, then text-to-image materials) suggests a newer LLM-era system built on those ideas. I do not know its name and did not look it up.

Choices that came from that background knowledge rather than from the design:
- The three analogy strategies (repetition / comparison / fraction) are loosely modelled on the "unit-based" vs "comparison" re-expression framing in that literature. The design only says "analogy strategy".
- Reading "similarity" as magnitude closeness, so that ratios near a graspable target score higher, reflects that literature's emphasis on comparisons of comprehensible size.
- The choice of familiar examples (football pitches, countries, landmark buildings) in the few-shot set.

Everything else (the pipeline structure, scoring dimensions, keyword categories and composer) follows the design text or my own defaults listed above.
