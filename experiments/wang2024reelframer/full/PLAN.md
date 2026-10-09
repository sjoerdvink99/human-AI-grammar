# Plan — System X (news article → script → character board → storyboard)

Design: `design.json` (3 processes, no references, no images).
Repository was empty; the design names the tool as a Flask/Python web app, so the stack is
**Flask (Python 3) backend + a single-page vanilla HTML/CSS/JS frontend** (no build step).
All model steps go through one function, `llm.call_model()` in `systemx/llm.py`, which shells out to
`claude -p --output-format json` with `CLAUDECODE` removed from the environment.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| article | artifact language | pasted news article text | `systemx/store.py` (state), `static/app.js` (textarea) |
| news_information | artifact record | `{headline, people[{name,role}], activities[], locations[], key_information[]}` | `systemx/schemas.py` |
| framing | selection categorical | one of a fixed set of narrative framings (`FRAMINGS`) | `systemx/schemas.py` |
| premise | artifact record | `{characters[{name,description}], plot, setting, key_information[]}`; v1 model, v2 human-edited | `systemx/schemas.py` |
| script_prompt | instruction language | composed instruction text, shown read-only | `systemx/pipeline.py` |
| script | artifact language | dialogue script, one `SPEAKER: line` per turn, `[bracketed]` scene notes allowed; versions kept | `systemx/store.py` |
| matched_spans | selection language* | `[{info_index, info, text, start, end}]` — verified exact substrings of the script | `systemx/pipeline.py` |
| highlighted_script | artifact visual | list of text segments with colour index, rendered as highlighted text | `systemx/pipeline.py`, `static/app.js` |
| visual_details | artifact record | `{characters[{name,appearance,costume,props}], backgrounds[{name,description}]}`; versions kept | `systemx/schemas.py` |
| image_prompts | instruction language* | `[{key, kind, name, prompt}]` one per character/background | `systemx/pipeline.py` |
| character_images / background_images | artifact visual* | SVG files per key, with earlier versions kept | `data/images/`, `systemx/store.py` |
| shot_descriptions | artifact record* | per dialogue turn `{turn, speaker, dialogue, shot_type, expression, gesture, action, background}` | `systemx/schemas.py` |
| shot_image_prompts | instruction language* | one prompt per shot | `systemx/pipeline.py` |
| shot_images | artifact visual* | black-and-white SVG per shot (greyscale enforced in code) | `data/images/` |
| storyboard | artifact multimodal | ordered panels: image + speaker + dialogue + shot notes; printable | `systemx/pipeline.py`, `static/app.js` |

## Transformations

| # | Actor / op | Function / component | File |
| --- | --- | --- | --- |
| P1.1 | model_1 extract~ | `extract_news_information` | pipeline.py |
| P1.2 | human select | framing buttons | app.js |
| P1.3 | model_1 generate~ | `generate_premise` | pipeline.py |
| P1.4 | human modify | premise editor form | app.js |
| P1.5 | tool compose | `compose_script_prompt` | pipeline.py |
| P1.6 | model_1 generate~ | `generate_script` | pipeline.py |
| P1.7/P1.10 | model_2 match | `match_information` | pipeline.py |
| P1.8/P1.11 | tool translate | `translate_highlights` | pipeline.py + highlighted view in app.js |
| P1.9 | human modify | script editor → "Save & re-check highlights" | app.js |
| P2.1 | model_1 generate~ | `generate_visual_details` | pipeline.py |
| P2.2/P2.5 | tool compose | `compose_image_prompts` | pipeline.py |
| P2.3/P2.6 | model_3 generate~ | `generate_image` (per prompt) | pipeline.py |
| P2.4 | human modify | visual-details editor → "Save & regenerate changed images" | app.js |
| P3.1 | model_1 generate~ | `generate_shot_descriptions` | pipeline.py |
| P3.2 | tool compose | `compose_shot_image_prompts` | pipeline.py |
| P3.3 | model_3 generate~ | `generate_image(bw=True)` | pipeline.py |
| P3.4 | tool compose | `compose_storyboard` | pipeline.py |

## Open choices (defaults taken)

- **Model provider**: Claude Code CLI. model_1 = `sonnet`; model_2 (semantic matcher, BERT in design) = `haiku`
  with a matching-only prompt, outputs verified against the script in code; model_3 (text-to-image) =
  `sonnet` instructed to draw a single SVG illustration — the only image-producing route without an API key.
- **Persistence**: one project at a time, saved as JSON in `data/project.json` (all versions kept), images in `data/images/`.
- **Layout**: three tabs (Script / Character board / Storyboard) matching the three processes; later tabs unlock when their inputs exist.
- **Triggers**: Process 2 starts from a "Request character board" button; Process 3 from "Request storyboard".
- **Generative handling**: spinners per step, regenerate buttons, JSON-schema structured output, validation in code.
