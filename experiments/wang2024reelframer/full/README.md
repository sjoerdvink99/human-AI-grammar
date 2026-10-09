# System X — news article → script → character board → storyboard

![Screenshot of the rebuilt app](screenshot.webp)

A Flask web app that helps journalists turn a news article into a dialogue script, a character
board and a black-and-white storyboard for a short social-media video. Built from `design.json`.

## Run

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python app.py            # http://127.0.0.1:5050  (PORT=… to change)
.venv/bin/python -m unittest discover -s tests -t .
```

Requires the Claude Code CLI (`claude`) on `PATH` and logged in. Every model step goes through
`systemx/llm.py:call_model`, which runs `claude -p --output-format json` with `CLAUDECODE` removed.
Model per role can be overridden with `SYSTEMX_MODEL_1/2/3`. A sample article is in `samples/article.txt`.
State (all versions) is saved in `data/project.json`, generated images in `data/images/`.

## Design → code

| Step | Design | Code |
| --- | --- | --- |
| P1.1 | `[model_1 extract]~` article → news_information | `pipeline.extract_news_information`, `POST /api/article` |
| P1.2 | `[human select]` framing | framing buttons, `renderFraming` in `static/app.js` |
| P1.3 | `[model_1 generate]~` → premise_1 | `pipeline.generate_premise`, `POST /api/premise` |
| P1.4 | `[human modify]` premise_1 → premise_2 | premise editor (`renderPremise`), `PUT /api/premise` |
| P1.5 | `[tool compose]` → script_prompt | `pipeline.compose_script_prompt` |
| P1.6 | `[model_1 generate]~` → script_1 | `pipeline.generate_script`, `POST /api/script` |
| P1.7, P1.10 | `[model_2 match]` → matched_spans* | `pipeline.match_information` |
| P1.8, P1.11 | `[tool translate]` → highlighted_script | `pipeline.translate_highlights` + highlighted view (`renderScript`) |
| P1.9 | `[human modify]` script_1 → script_2 | script editor, `PUT /api/script` |
| P2.1 | `[model_1 generate]~` → visual_details | `pipeline.generate_visual_details`, `POST /api/visual_details` |
| P2.2, P2.5 | `[tool compose]` → image_prompts* | `pipeline.compose_image_prompts` |
| P2.3, P2.6 | `[model_3 generate]~` → character/background images* | `pipeline.generate_image`, `POST /api/image` (one per prompt) |
| P2.4 | `[human modify]` visual_details_1 → _2 | board editor (`renderBoardTab`), `PUT /api/visual_details` |
| P3.1 | `[model_1 generate]~` → shot_descriptions* | `pipeline.generate_shot_descriptions`, `POST /api/shots` |
| P3.2 | `[tool compose]` → shot_image_prompts* | `pipeline.compose_shot_image_prompts` |
| P3.3 | `[model_3 generate]~` → shot_images* (B&W) | `pipeline.generate_image(bw=True)`, `POST /api/shot_image` |
| P3.4 | `[tool compose]` → storyboard | `pipeline.compose_storyboard`, `POST /api/storyboard`, `renderStoryboardTab` |
