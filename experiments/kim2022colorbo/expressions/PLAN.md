# PLAN — System X (mandala colouring with a projected AI palette)

The design has no goal, description, representation descriptions, references or images. From the
identifiers (sketch, mandala, capture, pieces, segments, used colours, AI palettes, completed
mandalas, projected view, layers) I read it as: a person draws and colours a mandala; on request the
system captures it, segments it into pieces, groups symmetric pieces, has a model suggest colours that
fit the colours already used (using a colour embedding learned from a palette dataset), renders several
completed versions, and projects them (onto the paper, via a projector window). The person can then
project one completion, or one layer of a completion, as a guide while they keep colouring.

Experiment rule: plan confirmations are not waited for; the recommended defaults below are taken.

## Stack (empty repo → minimal stack)

- Backend: Python 3 + FastAPI, numpy/scipy/Pillow for image processing (tool_2), in-memory session state.
- Frontend: Vite + React + TypeScript, single page + a separate `projector.html` window (tool_3).
- Model provider: one function `call_model()` in `backend/model_provider.py` that runs
  `claude -p … --output-format json` with `CLAUDECODE` removed from the environment.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| training_palettes | tabular | rows `name,c1..c5` (hex), `data/training_palettes.csv`, uploadable | backend/color_embedding.py |
| color_embedding | numeric | 77 colour tokens × 12-d vectors + token centre colours + 2-D map | backend/color_embedding.py, `data/color_embedding.json` |
| sketch | visual | line layer of the digital paper (or the physical drawing under the camera) | frontend/src/components/Paper.tsx |
| mandala | visual | paint layer of the digital paper composited over the sketch | frontend/src/components/Paper.tsx |
| request | instruction categorical | `harmonious` \| `contrasting` \| `calm` \| `vivid` (+ capture source) | frontend/src/types.ts |
| capture | visual | PNG snapshot of paper canvas or webcam frame | frontend/src/pipeline.ts |
| processed_image | visual | 512×512 square, white-balanced image + line mask | backend/image_tools.py |
| pieces | spatial* | connected regions between lines: label map + centroid, radius, angle, area, colour | backend/image_tools.py |
| used_colors | numeric* | distinct colours already painted (hex + RGB + #pieces) | backend/image_tools.py |
| segments | spatial* | groups of symmetric pieces (same ring, similar area, same state) | backend/image_tools.py |
| suggested_colors | numeric* | colours chosen by the model from embedding candidates | backend/pipeline.py |
| ai_palettes | numeric* | up to 4 assignments segment → colour | backend/pipeline.py |
| completed_mandalas | visual* | rendered PNGs, one per palette | backend/image_tools.py |
| projected_view_1/2/3 | visual | image sent to the projector window | backend/image_tools.py + frontend/projector |
| completion_choice | selection categorical | index of chosen completion | frontend/src/App.tsx |
| selected_completion | visual | overlay of chosen completion | backend |
| layer_choice | selection record | `{completion_index, x, y}` clicked on a completion | frontend |
| layers | visual* | one image per segment of the completion | backend |
| selected_layer | visual | the layer containing the click | backend |

## Transformations

| # | actor op | function | file |
| --- | --- | --- | --- |
| P1 | model train | `train_color_embedding()` (PPMI + SVD over palette co-occurrence) | backend/color_embedding.py |
| P2.1 | human specify | request buttons “Suggest: harmonious / contrasting / calm / vivid” | frontend RequestBar |
| P2.2 | tool_1 translate | `translateRequestToCapture()` (canvas snapshot / webcam frame) | frontend/src/pipeline.ts |
| P2.3 | tool_2 modify | `preprocess_capture()` | backend/image_tools.py |
| P2.4 | tool_2 extract | `extract_pieces_and_colors()` | backend/image_tools.py |
| P2.5 | tool_2 compose | `compose_segments()` | backend/image_tools.py |
| P2.6 | model match | `match_colors()` → `call_model()` (Claude CLI) | backend/pipeline.py |
| P2.7 | tool_2 select | `select_palettes()` | backend/pipeline.py |
| P2.8 | tool_2 modify | `fill_segments()` | backend/image_tools.py |
| P2.9 | tool_3 execute | `render_projection_grid()` + projector window | backend + frontend/projector |
| P2.10 | human modify | painting / drawing on the paper (loop back; rounds kept) | frontend Paper |
| P3.1 | human select | click “Project” on a completion | frontend Gallery |
| P3.2 | tool_2 select | `select_completion()` | backend/pipeline.py |
| P3.3 | tool_3 execute | `render_overlay()` + projector | backend + projector |
| P4.1 | human select | “Layer mode”: click a region on a completion | frontend Gallery |
| P4.2 | tool_2 decompose | `decompose_layers()` | backend/image_tools.py |
| P4.3 | tool_2 select | `select_layer()` | backend/pipeline.py |
| P4.4 | tool_3 execute | projector | frontend/projector |

## Open choices (defaults taken)

- Model provider: Claude Code CLI behind `call_model()`. **Deviation**: `model train` is a real
  learned embedding trained locally (PPMI + SVD); an LLM cannot output a trained embedding, and the
  match step needs real vectors. The match step uses Claude, constrained to embedding candidates.
- Training data: a hand-written seed CSV of palettes shipped in `data/`; users can upload their own CSV.
- Persistence: in-memory rounds per server process; embedding saved as JSON.
- Physical setup: webcam optional; a digital paper canvas is the default so the app runs anywhere.
- Projector: a second browser window (`/projector.html`) fed through BroadcastChannel; put it full-screen
  on a projector; arrow keys / +/- to align.
