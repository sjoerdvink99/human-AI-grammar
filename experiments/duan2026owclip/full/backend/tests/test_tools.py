"""Unit tests for deterministic steps (no model downloads needed)."""
import os
import sys
import tempfile
from pathlib import Path

os.environ["DATA_DIR"] = tempfile.mkdtemp()
os.environ["LLM_PROVIDER"] = "fake"
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402
import pytest  # noqa: E402

from app import llm, tools  # noqa: E402
from app.detector import new_class_scores  # noqa: E402
from app.state import NewClass  # noqa: E402


def test_decompose_json_array():
    raw = 'Sure:\n["long neck", "brown patches", "long neck", "ossicones on head"]'
    assert tools.decompose_phrases(raw, "giraffe") == ["long neck", "brown patches", "ossicones on head"]


def test_decompose_numbered_lines_and_limit():
    raw = "\n".join(f"{i}. feature number {i}" for i in range(1, 14))
    out = tools.decompose_phrases(raw, "x")
    assert len(out) == 10 and out[0] == "feature number 1"


def test_decompose_rejects_unusable_reply():
    with pytest.raises(ValueError):
        tools.decompose_phrases("I cannot help with that.", "x")


def test_compose_prompt_contains_class():
    assert '"zebra"' in tools.compose_phrase_prompt("okapi") and '"okapi"' in tools.compose_phrase_prompt("okapi")


def test_fake_llm_roundtrip():
    assert len(tools.decompose_phrases(llm.complete("p"), "x")) == 10


def test_point_in_polygon():
    sq = [[0, 0], [1, 0], [1, 1], [0, 1]]
    assert tools._inside(0.5, 0.5, sq) and not tools._inside(1.5, 0.5, sq)


def test_select_by_ranges_splits_simple_and_hard():
    c = NewClass(name="x", origin="related", similarity_ids=[1, 2, 3, 4], similarity_scores=[0.30, 0.27, 0.24, 0.1])
    r = tools.select_by_ranges(c, {"simple": [0.26, 0.4], "hard": [0.2, 0.26]})
    assert [x["id"] for x in r["simple"]] == [1, 2] and [x["id"] for x in r["hard"]] == [3]


def test_validate_class_name():
    assert tools.validate_class_name("  Fire   Hydrant ") == "fire hydrant"
    with pytest.raises(ValueError):
        tools.validate_class_name("person")
    with pytest.raises(ValueError):
        tools.validate_class_name("")


def test_new_class_scores_prefers_prompt_direction():
    t = np.zeros(4, np.float32); t[0] = 1
    p = {"text_prompt": t, "visual_prompt": t, "bias": -5.0, "scale": 30.0}
    emb = np.array([[1, 0, 0, 0], [0, 1, 0, 0]], np.float32)
    s = new_class_scores(emb, p)
    assert s[0] > 0.99 and s[1] < 0.01
