# Implementation notes — decisions the design did not determine

## Stack and libraries
- **Backend**: Flask 3 on Python 3 (the design names the tool as a Flask/Python web app). No other Python dependencies.
- **Frontend**: one static page, vanilla JS + CSS, no build step and no frontend framework. Full re-render from state on each change; in-progress edits kept in client-side drafts so re-renders never discard typing, and focus/caret are restored.
- **Tests**: stdlib `unittest` with the model call mocked (`tests/test_pipeline.py`) for the tool steps and output validation.

## Model provider
- One function, `systemx/llm.py:call_model(role, system, prompt, schema)`, runs `claude -p --output-format json --tools "" --no-session-persistence --system-prompt … [--json-schema …]` from an empty temp directory with `CLAUDECODE` removed. Structured output (`structured_output`) is used for every record.
- **model_1 (LLM)**: `sonnet`.
- **model_2 (BERT semantic matcher in the design)**: `haiku`, with a matching-only prompt that must return verbatim quotes per information point. Code keeps only quotes found in the script (exact, then whitespace/case-insensitive), drops overlaps and out-of-range indices. A real embedding matcher could be swapped in behind the same function.
- **model_3 (text-to-image in the design)**: no image API is available, so `sonnet` is instructed to act as a text-to-image model and return one SVG. Output is extracted, sanitised (scripts, event handlers, foreignObject, external hrefs removed), given a 540×960 (9:16) viewBox if missing, and parsed as XML to validate. Images are shown with `<img>`.
- "Black-and-white" for shot images is enforced in code by wrapping the SVG in a desaturating `feColorMatrix` filter, not only by the prompt.
- Timeouts: 300 s (model_1/3), 180 s (model_2). Errors surface as a red banner with "Try again".

## Data formats
- `news_information`: `{headline, people[{name, role}], activities[], locations[], key_information[]}`.
- `framing`: fixed set of six keys — explainer, personal_story, dialogue (curious friend / knowledgeable friend), debate, street_interview, myth_vs_fact. The design says only "a narrative framing"; the set is my choice.
- `premise`: `{characters[{name, description}], plot, setting, key_information[]}`. The premise's `key_information` are "the chosen information points" that model_2 matches against.
- `script`: plain text, one `NAME: line` per dialogue turn, `[bracketed]` scene directions on their own lines. Format is required in the script prompt and checked in code (at least one turn). Dialogue turns parsed by regex for Process 3.
- `matched_spans`: `[{info_index, info, text, start, end}]` character offsets into the script.
- `highlighted_script`: `{segments[{text, info_index|null}], covered[], missing[]}` — the "visual" is rendered by the frontend as colour-coded `<mark>`s with a legend; points with no match are flagged "not found in script".
- `visual_details`: `{characters[{name, appearance, costume, props}], backgrounds[{name, description}]}`.
- `image_prompts`: `[{key: "character:<name>" | "background:<name>", kind, name, prompt}]`.
- `shot_descriptions`: one per parsed dialogue turn (guaranteed in code even if the model skips turns): `{turn, speaker, dialogue, shot_type, expression, gesture, action, background}`.
- `storyboard`: `{panels[shot fields + image]}`.
- Persistence: one project at a time in `data/project.json`, each identifier stored as a list of versions; images as SVG files in `data/images/`. "New project" clears both.

## Process wiring and interaction details
- Three tabs = three processes (Script / Character board / Storyboard). Tab 2 unlocks when a script exists; tab 3 when visual details exist.
- P1: article textarea (≥200 chars) → extraction runs immediately. Clicking a framing card is the `select` and immediately triggers premise generation; clicking another framing regenerates.
- P1.4: premise is an editable form (add/remove characters and information points). "Save premise & write script" stores premise_2 even when unedited (reviewing counts as accepting), then compose → generate → match → translate in one request. The composed script prompt is visible in a collapsible panel.
- P1.9: "Edit script" switches the highlighted view to a textarea; "Save & re-check highlights" stores a new version and re-runs match + translate. The loop may repeat; all script versions are kept and can be viewed read-only via version buttons.
- The script prompt also includes the framing (it is present in the state before `[tool compose]`).
- P2 is triggered by "Request character board". Images are generated one request per prompt, 4 in parallel, filling in progressively. P2.4 edits are made in place on the board; "Save & regenerate changed images" stores visual_details_2, recomposes prompts, and regenerates only images whose prompt changed (plus missing ones). Per-image "Regenerate" button; earlier image versions are kept as thumbnails; a "description changed" badge marks stale images.
- P3 is triggered by "Request storyboard". Shot images are drawn 4 at a time, then the storyboard is composed automatically. Shot prompts include the speaker's appearance/costume/props, any other character named in the action, and the chosen background's description. The character/background images themselves are not sent to model_1 or model_3 (text-only CLI path); their descriptions are.
- Storyboard layout: responsive grid of 9:16 panels (number badge, speaker, dialogue, shot type, setting, expression/gesture/action). "Print / save as PDF" uses a print stylesheet (3 columns).
- Video recording/editing is out of scope, per the design's goal.

## Styling
- Neutral light UI, system font, one blue accent, monospace script view, eight pastel highlight colours shared between premise key-information swatches and script highlights.

## Model prompts
- All prompts are in `systemx/pipeline.py` next to the step they implement. Notable choices: 60–90 s vertical reel; 2–4 characters; 3–6 key facts in the premise, 4–8 in extraction; 8–16 dialogue turns with a hook first line; model_2 quotes at most one sentence each; 1–3 backgrounds; one shot per dialogue turn; image prompts in "character design sheet" / "set with no people" / "black-and-white storyboard illustration" styles.

## Verification
- Unit tests pass (4). Live run against the CLI with `samples/article.txt` exercised every endpoint: extract, premise, premise edit, script + match + translate, script edit + rematch, visual details + prompts, one character image, shots (16 for 16 turns), one B&W shot image, storyboard compose. The frontend was checked for JS syntax and served correctly, but not clicked through in a browser in this session.

## Did the design remind me of a published system?
Yes. The combination — journalists turning news articles into short social-video scripts, choosing a narrative framing, a "character board", and black-and-white storyboards, with an LLM, a BERT-based matcher that highlights information in the script, and a text-to-image model — strongly resembles **ReelFramer** (Wang et al., "ReelFramer: Human-AI Co-Creation for News-to-Video Translation", CHI 2024 / arXiv 2023, Columbia).

What came from that knowledge rather than the design: very little, deliberately. The overall three-stage UI was dictated by the design's three processes. My list of six framings is my own generic set and is *not* the original system's framings (I recall the original offered a small number of more specific framings, possibly including dramatic/reenactment-style options, but I did not try to reproduce them). The idea that the information highlighting acts as a fact-coverage check for journalistic accuracy, and hence flagging "not found in script" points, is partly informed by recalling that system's emphasis on journalistic integrity, though the design's "help the journalist review" points the same way. Everything else (SVG as the image stand-in, data formats, layout, prompts) was chosen independently.
