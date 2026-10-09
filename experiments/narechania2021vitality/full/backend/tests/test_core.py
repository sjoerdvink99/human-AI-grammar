"""Deterministic tests for tool_1, tool_3, tool_6 and the model-output validation."""
import numpy as np

from app import embed, prepare
from app.search import SimilaritySettings, match_seeds
from app.store import VectorIndex


def rec(**kw):
    base = {"key": "k", "title": "A paper", "authors": ["X"], "venue": "Comput. Graph. Forum", "year": 2021, "doi": "10/x"}
    return {**base, **kw}


def test_tool_1_filters_venue_year_and_front_matter():
    rows = [rec(), rec(venue="Other"), rec(year=1999), rec(title="Editorial"), rec(doi=None)]
    assert len(list(prepare.tool_1_select_venues(rows))) == 1


def test_tool_3_cleans_and_dedupes():
    abstract = "<p>Abstract: " + "word " * 60 + "</p>"
    rows = [rec(abstract=abstract, keywords=["Vis"]), rec(title="A Paper.", abstract=abstract), rec(title="Short", abstract="too short")]
    out = prepare.tool_3_clean(rows)
    assert len(out) == 1 and out[0]["id"] == 0
    assert not out[0]["abstract"].startswith("<") and not out[0]["abstract"].lower().startswith("abstract")
    assert out[0]["keywords"] == ["vis"]


def test_validate_rejects_malformed_vectors():
    good = [1] * embed.DIM
    got = embed._validate({"a": good, "b": [1, 2], "c": "x"}, ["a", "b", "c", "d"])
    assert list(got) == ["a"]


def test_glove_embed_averages_word_vectors():
    v = {"graph": np.ones(embed.DIM, np.float32), "color": np.zeros(embed.DIM, np.float32)}
    out = embed.glove_embed(["graph color graph", "nothing here"], v)
    assert np.allclose(out[0], 2 / 3) and not out[1].any()


def test_match_seeds_excludes_seeds_and_ranks():
    emb = np.array([[1, 0], [0.9, 0.1], [0, 1], [0.1, 0.9]], np.float32)
    xy = np.array([[0, 0], [0.1, 0], [1, 1], [0.9, 1]], np.float32)
    idx = VectorIndex(emb, xy)
    nd = match_seeds(idx, [0], SimilaritySettings(k=2))
    assert nd[0][0] == 1 and 0 not in [i for i, _ in nd]
    two = match_seeds(idx, [2], SimilaritySettings(dims="2D", k=1))
    assert two[0][0] == 3
