# System X — interactive image restoration

![Screenshot of the rebuilt app](screenshot.webp)

A convolutional generator network is fitted to one damaged image (deep-image-prior style) to fill
the masked damage. You then refine the result by painting corrections or editing the damage mask,
choosing how many more training iterations to run each time, and finally export the restored image.

## Run

```bash
./run.sh            # creates .venv, installs Flask + PyTorch, makes the sample, serves http://127.0.0.1:5173
```

Click **Load sample damaged image + mask** (or upload your own image and a white-on-black mask, or draw
the mask on the image), then **Restore**. Training uses Apple MPS, CUDA, or CPU (CPU is ~15× slower).

Environment: `PORT` (5173), `SYSTEMX_MAX_SIDE` (384, working resolution), `SYSTEMX_INITIAL_ITERATIONS` (1200).

Tests: `.venv/bin/python -m pytest tests` (generator + API for processes 1–3).
Browser walkthrough of all four processes (needs `playwright` + `playwright install chromium` and a running
server on port 5199): `.venv/bin/python scripts/e2e_browser.py <screenshot-dir>`.

## Design → code

The design is in `design.json`; the plan in `PLAN.md`; open decisions in `NOTES.md`.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Initial restoration | `[model train]` damaged_image_1 + mask_1 → generator_1 | `POST /api/sessions` → `run_job` → `GeneratorProvider.train` (`server/app.py`, `server/generator.py`) |
| 1 | `[model translate]` generator_1 → restoration_1 | `GeneratorProvider.translate` |
| 2 Painting-guided refinement | `[human generate]` paint_layer_1 | Paint tab, brush/eraser on `#paint-canvas` (`web/app.js`) |
| 2 | `[human specify]` paint_iterations_1 | `#paint-iterations` |
| 2 | `[tool compose]` → painted_image_1 | `composePaintedImage()` (`web/app.js`) |
| 2 | `[model train]` → generator_2 | `POST /api/sessions/<id>/paint` |
| 2 | `[model translate]` → restoration (loop) | `run_job` → `translate`; UI returns to the refine view |
| 3 Mask-guided refinement | `[human modify]` mask_1 → mask_2 | Mask tab, include/exclude brush on `#mask-canvas` |
| 3 | `[human specify]` mask_iterations_1 | `#mask-iterations` |
| 3 | `[model train]` → generator_2 | `POST /api/sessions/<id>/mask` |
| 3 | `[model translate]` → restoration (loop) | `run_job` → `translate` |
| 4 Export restoration | `[human select]` export_choice_1 | Export tab `#export-choice` |
| 4 | `[tool execute]` → exported_image_1 | `exportRestoration()` (canvas → download) |

The model actor sits behind one class, `GeneratorProvider` (`train`, `translate`), so it can be swapped.
