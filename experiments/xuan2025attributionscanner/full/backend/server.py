"""HTTP API + static frontend (tool_5: the interactive visual analytics interface)."""
from __future__ import annotations

import os

import numpy as np
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .mitigate import corrupt_images
from .inspect_slice import png, render_heatmap, select_slice_items
from .pipeline import App

FRONTEND = os.path.join(os.path.dirname(__file__), "..", "frontend")


class AnnotationIn(BaseModel):
    version: int
    slice: int
    label: str | None = None  # core | spurious | mislabeled | None (clear)
    note: str = ""


class MitigateIn(BaseModel):
    version: int
    threshold: float = Field(0.6, ge=0.0, le=1.0)
    mask_threshold: float = Field(0.7, ge=0.05, le=0.95)


class ResliceIn(BaseModel):
    version: int
    k: int = Field(16, ge=2, le=60)


def create_app(state: App | None = None, bootstrap: bool = True) -> FastAPI:
    app = FastAPI(title="System X")
    st = state or App(n_train=int(os.environ.get("N_TRAIN", 3000)))
    app.state.sx = st
    if bootstrap and not st.analyses:
        st.run_job(st.bootstrap)

    def get(version: int | None):
        v = version or st.latest
        if v not in st.analyses:
            raise HTTPException(404, "analysis not ready")
        return st.analyses[v]

    @app.get("/api/status")
    def status():
        return {"busy": st.busy, "step": st.step, "log": st.log[-40:], "error": st.error,
                "versions": sorted(st.analyses), "latest": st.latest, "class_names": st.class_names}

    @app.get("/api/versions")
    def versions():
        return [{"version": a.version, "trained_on": a.trained_on, "test_report": a.test_report,
                 "n_slices": len(a.slice_metrics), "n_annotations": len(a.annotations)}
                for a in (st.analyses[v] for v in sorted(st.analyses))]

    @app.get("/api/overview")
    def overview(version: int | None = None):
        a = get(version)
        return {
            "version": a.version,
            "trained_on": a.trained_on,
            "test_report": a.test_report,
            "train_log": a.clf.train_log,
            "mosaic": a.overview["mosaic"],
            "slice_table": a.overview["slice_table"],
            "points": {
                "x": np.round(a.positions[:, 0], 4).tolist(),
                "y": np.round(a.positions[:, 1], 4).tolist(),
                "slice": a.slice_memberships.tolist(),
                "label": st.labels.tolist(),
                "prediction": a.predictions.tolist(),
            },
            "annotations": {str(s): r for s, r in a.annotations.items()},
            "spuriousness": np.round(a.spuriousness_scores, 4).tolist(),
            "class_names": st.class_names,
        }

    @app.get("/api/slices/{slice_id}")
    def slice_items(slice_id: int, version: int | None = None):
        """[tool_5 select]: images and masks of the selected slice."""
        a = get(version)
        idx = select_slice_items(slice_id, a.slice_memberships, a.confidences, a.predictions, st.labels)
        if not idx:
            raise HTTPException(404, "empty slice")
        return {"slice": slice_id, "version": a.version, "items": [
            {"index": i, "label": st.class_names[st.labels[i]], "prediction": st.class_names[a.predictions[i]],
             "confidence": round(float(a.confidences[i]), 3), "correct": bool(a.predictions[i] == st.labels[i])}
            for i in idx]}

    @app.get("/api/images/{index}.png")
    def image(index: int, version: int | None = None, heatmap: int = 0, corrupted: int = 0, scale: int = 2,
              preview_mask: float = 0.0):
        """Raw image, or [tool_5 translate]: attribution heatmap overlay.
        corrupted=v shows the corrupted_images used to train classifier_v; preview_mask=t previews
        the [tool_7 modify] corruption of this image at mask threshold t before committing."""
        if not 0 <= index < len(st.images):
            raise HTTPException(404)
        img = st.images[index]
        if corrupted:
            src = st.corrupted.get(corrupted)
            if src is None:
                raise HTTPException(404, "no corrupted data for that version")
            img = src[index]
        if preview_mask:
            a = get(version)
            img = corrupt_images(img[None], a.mask(index)[None], np.zeros(1, int), [0],
                                 float(np.clip(preview_mask, 0.05, 0.95)), seed=index)[0][0]
        if heatmap:
            img = render_heatmap(img, get(version).mask(index))
        return Response(png(img, max(1, min(scale, 4))), media_type="image/png",
                        headers={"Cache-Control": "max-age=3600"})

    @app.get("/api/summaries/{version}/{slice_id}.png")
    def summary(version: int, slice_id: int):
        a = get(version)
        if slice_id not in a.slice_summaries:
            raise HTTPException(404)
        return Response(a.slice_summaries[slice_id], media_type="image/png")

    @app.post("/api/annotations")
    def annotate(body: AnnotationIn):
        """[human assign] / [human modify] -> [tool_6 evaluate]."""
        if st.busy:
            raise HTTPException(409, "a job is running")
        try:
            a = st.annotate(body.version, body.slice, body.label, body.note)
        except (KeyError, ValueError) as e:
            raise HTTPException(400, str(e))
        return {"annotations": {str(s): r for s, r in a.annotations.items()},
                "spuriousness": np.round(a.spuriousness_scores, 4).tolist()}

    @app.post("/api/mitigate/preview")
    def mitigate_preview(body: MitigateIn):
        get(body.version)
        return st.mitigation_preview(body.version, body.threshold)

    @app.post("/api/mitigate")
    def mitigate(body: MitigateIn):
        get(body.version)
        prev = st.mitigation_preview(body.version, body.threshold)
        if not prev["target_slices"]:
            raise HTTPException(400, "no slice reaches the spuriousness threshold")
        try:
            st.run_job(st.mitigate, body.version, body.threshold, body.mask_threshold)
        except RuntimeError as e:
            raise HTTPException(409, str(e))
        return {"started": True, **prev}

    @app.post("/api/reslice")
    def reslice(body: ResliceIn):
        get(body.version)
        try:
            st.run_job(st.reslice, body.version, body.k)
        except RuntimeError as e:
            raise HTTPException(409, str(e))
        return {"started": True}

    @app.get("/")
    def index():
        return FileResponse(os.path.join(FRONTEND, "index.html"))

    app.mount("/static", StaticFiles(directory=FRONTEND), name="static")
    return app


app = create_app() if os.environ.get("SX_NO_AUTOSTART") != "1" else None
