# Notes — decisions the design did not determine

The design has three process expressions and nothing else: no goal, no process or system
description, no representation descriptions, no references and no images. Everything below
was decided by me.

## Interpretation

- **What the system is for.** Inferred from identifiers alone: a person enters a sentence
  containing a data value; the system produces concrete analogies ("about 1.6 million football
  pitches"), ranks them, lets the person reweight, pick and edit one, then helps make an
  illustration of it.
- **Contents of each representation** (none were described):
  - `data_sentence`: a free-text sentence containing one quantity.
  - `analogy_settings`: `{audience, count, domains, analogyStyle, locale}`.
  - `few_shot_examples`: three editable default example analogy sentences.
  - `analogy_objects`: `{id, object, description, dimension, target_label, target_value, target_unit, object_value, object_unit}`,
    plus `familiarity` and `source_note` after the first modify, and `base_unit, target_base, object_base` after the second.
  - `calculated_analogies`: object record + `{ratio, ratio_display, direction: times|fraction}`.
  - `ranking_scores`: four metrics in 0–1 (number simplicity, conciseness, readability, familiarity) and a weighted total.
  - `ranking_weights`: one 0–1 weight per metric.
  - `design_keywords`: `{subjects[], styles[], colors[], composition[]}`.
  - `selected_keywords`: plain keyword strings; their category is looked up in `design_keywords_2`.
- **The two consecutive `[model_1 modify]` steps on analogy objects** were not described. I made
  the first a fact-check (correct typical values, add familiarity 1–5 and a source note) and the
  second a unit alignment (convert target and object to one common base unit), so that the
  following `[tool execute]` can be a plain division.
- **`[tool execute]`** = ratio arithmetic (target_base / object_base), rounded to two significant
  digits for display; ratios < 1 are shown as "N% of" or "1/N of". Records with non-positive values are dropped.
- **`[tool compose]` → sentences** = one fixed template: "{Target} is about {N times} the {dimension} of {object}."
- **`[model_1 modify]` → sentences** = fluent rewrite. Enforced in code: a rewrite that does not keep
  the computed number (digits, or spelled-out small numbers / "twice" / "half") is rejected and the
  template sentence kept; the UI marks rejected rewrites.
- **`[tool evaluate]` metrics** (all deterministic): number simplicity (magnitude 1.5–20× best, fewer
  significant digits better), conciseness (word count), readability (Flesch reading ease with a
  heuristic syllable counter), familiarity (from the model-rated field in the object record — the
  tool only reads it). Default weights: simplicity 1, conciseness 0.5, readability 0.5, familiarity 1.
- **`[tool rank]`** = sort by weighted total, descending.
- **Process 2 trigger:** starts automatically when process 1 finishes; ranking updates live on
  every slider move. Rank movement arrows compare ranked_analogies_2 with ranked_analogies_1
  (the earlier version is kept for this comparison).
- **Theme/keywords:** theme is 2–3 sentences, read-only (theme_1 is unchanged in the design);
  keywords are editable chips (human modify) and toggleable (human select), with the first three
  subjects, first style and first colour preselected.
- **`[tool compose]` → image prompts:** one prompt per selected *subject* keyword; selected style,
  colour and composition keywords are appended to every prompt; the theme is included. If no subject
  is selected, one prompt for "the main scene of the theme".
- **`model_2` (image generation):** no image API is available, so model_2 is the same Claude CLI with a
  separate "SVG illustrator" system prompt, returning a standalone 400×400 SVG per prompt. Output is
  validated and sanitised (must contain `<svg>…</svg>`; scripts, event handlers, foreignObject and
  external hrefs removed). Materials are generated in parallel, each with its own loading state and
  regenerate button. Swap `generateIllustrationMaterial`/`callModel` for a raster image model to change this.
- **`[human compose]`:** an 800×500 HTML stage. Click a material to add it; drag to move; sliders for
  size and rotation; bring-to-front/send-to-back; remove; background colour; "Add analogy caption"
  adds the chosen analogy as a text item (double-click to edit). Export to PNG at 2× via canvas.

## Generative handling (`~`)

- Process 1 runs step by step from the browser, so every intermediate representation is shown in an
  expandable step list with actor badges, running/done/error status and a spinner. Changed cells between
  analogy_objects_1 and _2 are highlighted (hover shows the old value).
- Regeneration: "Regenerate analogies", "Regenerate theme & keywords", per-material ↻ and "Regenerate all materials".
- All model outputs use `--json-schema` structured output, then are validated in `server/pipeline.js`
  (positive finite numbers, familiarity 1–5, ids merged back; invalid modifications fall back to the previous version).

## Technical choices

- **Stack:** Node 20, zero npm dependencies, `node:http` server, vanilla ES-module frontend, no build step.
  Deterministic tools live in `shared/tools.js` and are imported by both the browser and the tests.
- **Model provider:** `server/model.js#callModel` is the only provider boundary. It runs
  `claude -p --output-format json --json-schema <schema> --system-prompt <role prompt> --tools ""`, prompt
  on stdin, `CLAUDECODE` removed from the environment, 240 s timeout; uses `structured_output`, falls back to parsing JSON from `result`.
  Two role configurations (`model_1` analogy/text expert, `model_2` SVG illustrator), each overridable with `MODEL_1`/`MODEL_2`.
- **Model prompts:** written in `server/pipeline.js`, one per operation, each built only from the
  representations in the preceding state (e.g. the theme prompt sees only chosen_analogy_2).
- **Persistence:** none server-side; state lives in the page. "Export session JSON" downloads every representation and version.
- **Layout/styling:** single page, three numbered panels (Generate / Rank & choose / Illustrate) with a sticky top nav;
  later panels are dimmed until their input exists. Neutral light theme, blue accent, system font; caption in Georgia.
  Ranked analogies are cards with per-metric bars and a total bar.
- **Default example data:** Amazon deforestation 2022 (11,568 km²) as the prefilled data sentence.
- **Tests/type check:** `node --test` (8 tests on tool steps, SVG sanitiser, JSON extraction); `tsc --checkJs` with a jsconfig.

## Verification

- `npm test`: 8/8 pass. `npm run typecheck`: no errors.
- All six model endpoints were exercised end-to-end against the running server with the real CLI
  (generate → verify → align → execute → compose → polish → evaluate → rank → theme → compose prompts → SVG material);
  all returned valid output.
- The page loads in headless Chromium and the frontend module runs (inputs, few-shot list and the
  nine-step process 1 tracker render). The human steps (sliders, select, edit, chips, composer, PNG
  export) type-check but were not clicked through in a browser in this session.

## Did the design remind me of a published system?

Yes. The pipeline — data sentence → reference objects → arithmetic → analogy sentences → ranking →
illustration — resembles research on **data analogies / "perspectives" for numbers**: Barrio, Goldstein
and Hofman's work on re-expressing large numbers through familiar measurements ("Improving comprehension
of numbers in the news", CHI 2016), and Riederer et al.'s follow-ups on concrete scales. The extension
into LLM-generated analogies with ranking and then theme/keyword-driven illustration also reminds me of
recent LLM-based tools for generating and illustrating data analogies (I recall a CHI/VIS-era system along
these lines but cannot name it with confidence, so I did not rely on its specifics).

Choices that came from that background knowledge rather than from the design:
- Treating the objects as **familiar reference measurements with a shared dimension** and computing a ratio
  (the "perspective" idea), and the "N times the area of X" sentence template.
- The **number simplicity** metric (prefer small, round multipliers) and **familiarity** of the reference object
  as ranking criteria — both are recurring findings in that literature.
- The default example sentences in the few-shot list (football pitches, Olympic pools, elephants) are
  conventional journalism analogies.

Everything else (the specific two modify steps, the metrics' formulas, the UI, the SVG-based model_2, the composer)
was my own choice.
