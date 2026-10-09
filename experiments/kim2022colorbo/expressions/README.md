# System X — mandala colouring with projected AI palettes

![Screenshot of the rebuilt app](screenshot.webp)

You draw and colour a mandala, either on the built-in digital paper or on real paper under a webcam.
When you ask for colours, the app captures the mandala and splits it into pieces. It groups pieces
that mirror each other into segments. A model then picks colours that go with the ones you have
already used, choosing from a colour embedding trained on designer palettes. The app renders up to four
finished versions and sends them to a projector window. From there you can project one finished
version, or just one layer of it, onto the paper as a guide while you keep colouring.

## Run

```bash
./run.sh            # builds the frontend, serves http://127.0.0.1:8000
```

Development: `cd backend && ../.venv/bin/uvicorn main:app --reload --port 8000` and `cd frontend && npm run dev`
(http://localhost:5173, `/api` is proxied).

Requirements: Python 3.11+, Node 18+, and the Claude Code CLI (`claude`) on the PATH. Every LLM call
goes through `call_model()` in `backend/model_provider.py`, which runs `claude -p … --output-format json`
with `CLAUDECODE` removed from the environment. To use another provider, swap that one function.
Optional environment variables: `CLAUDE_MODEL` (for example `haiku`) and `MODEL_TIMEOUT_S`.
If the CLI fails, the app falls back to the embedding ranking and says so in the UI.

Projector: click **Open projector window**, move it to the projector and press `f`. Use the arrow
keys, `+`/`-` and `[`/`]` to line it up with the paper.

Tests: `.venv/bin/python -m pytest backend/tests` · type check: `cd frontend && npm run typecheck`.

## Design → code

The design is in `design.json`; PLAN.md has the full table of representations.

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model train]` training_palettes → color_embedding | `train_color_embedding()` in `backend/color_embedding.py`; `POST /api/color_embedding/train`; UI `EmbeddingPanel.tsx` |
| 2 | `[human specify]` request | request buttons in `frontend/src/App.tsx` (`REQUEST_MODES` in `types.ts`) |
| 2 | `[tool_1 translate]` request → capture | `translateRequestToCapture()` in `frontend/src/pipeline.ts`; `snapshot()` in `Paper.tsx` / `Camera.tsx` |
| 2 | `[tool_2 modify]` capture → processed_image | `preprocess_capture()` in `backend/image_tools.py` |
| 2 | `[tool_2 extract]` → pieces*, used_colors* | `extract_pieces_and_colors()` in `backend/image_tools.py` |
| 2 | `[tool_2 compose]` → segments* | `compose_segments()` in `backend/image_tools.py` |
| 2 | `[model match]` → suggested_colors* | `match_colors()` in `backend/pipeline.py` → `call_model_json()` |
| 2 | `[tool_2 select]` → ai_palettes* | `select_palettes()` in `backend/pipeline.py` |
| 2 | `[tool_2 modify]` → completed_mandalas* | `complete_mandalas()` / `fill_segments()` |
| 2 | `[tool_3 execute]` → projected_view_1 | `render_projection_grid()` + `projectView()` + `src/projector.ts` |
| 2 | `[human modify]` (loop) | painting and drawing in `Paper.tsx` (or on real paper), then asking again; each round is kept under “Earlier rounds” |
| 3 | `[human select]` completion_choice | click a completion or its **Project** button (`Gallery.tsx`) |
| 3 | `[tool_2 select]` → selected_completion | `select_completion()`; `POST /api/rounds/{id}/select_completion` |
| 3 | `[tool_3 execute]` → projected_view_2 | overlay of the new fills only, sent with `projectView()` |
| 4 | `[human select]` layer_choice | **Layer mode**, then click a region of a completion: `{completion_index, x, y}` |
| 4 | `[tool_2 decompose]` → layers* | `decompose_layers()` in `backend/image_tools.py` |
| 4 | `[tool_2 select]` → selected_layer | `decompose_and_select_layer()` in `backend/pipeline.py` |
| 4 | `[tool_3 execute]` → projected_view_3 | `projectView()` |
