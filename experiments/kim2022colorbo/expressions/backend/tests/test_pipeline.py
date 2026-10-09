import base64
import io
import math
import sys
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import color_embedding as ce  # noqa: E402
import pipeline as pl  # noqa: E402
import model_provider  # noqa: E402


def mandala_png(color_inner=True) -> str:
    img = Image.new("RGB", (600, 600), "white")
    d = ImageDraw.Draw(img)
    c = 300
    for r in (40, 110, 180, 250):
        d.ellipse([c - r, c - r, c + r, c + r], outline="black", width=4)
    for k in range(8):  # spokes between ring 40 and 180 -> 8 pieces per ring
        a = 2 * math.pi * k / 8
        d.line([c + 40 * math.cos(a), c + 40 * math.sin(a), c + 180 * math.cos(a), c + 180 * math.sin(a)], fill="black", width=4)
    if color_inner:
        from PIL import ImageDraw as _D
        _D.floodfill(img, (c, c), (230, 80, 60))
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


@pytest.fixture(scope="module")
def emb():
    return ce.train_color_embedding(ce.load_training_palettes())


def test_embedding_shapes(emb):
    assert emb.vectors.shape == (ce.n_tokens(), ce.DIM)
    assert emb.n_palettes >= 50


def test_round_segments():
    r = pl.start_round(mandala_png(), "harmonious", "paper")
    # centre disc + 8 + 8 + outer ring
    assert len(r.pieces) == 18
    counts = sorted(s["count"] for s in r.segments)
    assert counts == [1, 1, 8, 8]
    assert len(r.used_colors) == 1
    assert r.segments[0]["colored"]


def test_match_fallback_and_complete(emb, monkeypatch):
    def boom(*a, **k):
        raise model_provider.ModelError("offline")
    monkeypatch.setattr(pl, "call_model_json", boom)
    r = pl.start_round(mandala_png(), "vivid", "paper")
    pl.match_colors(emb, r)
    assert r.match_source == "embedding fallback" and len(r.suggested_colors) >= 3
    pl.select_palettes(emb, r)
    assert 1 <= len(r.ai_palettes) <= 4
    pl.complete_mandalas(r)
    assert len(r.completed) == len(r.ai_palettes)
    res = pl.decompose_and_select_layer(r, 0, 300 + 75, 300 + 10)
    assert res["selected_index"] is not None


def test_match_rejects_non_candidate_colours(emb, monkeypatch):
    monkeypatch.setattr(pl, "call_model_json", lambda *a, **k: {"suggested_colors": [{"hex": "#123456"}]})
    r = pl.start_round(mandala_png(), "calm", "paper")
    pl.match_colors(emb, r)
    assert "#123456" not in [s["hex"] for s in r.suggested_colors]
