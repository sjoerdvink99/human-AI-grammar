"""Unit tests for the deterministic tools and the local model_2. Run: python3 -m unittest discover tests"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))

import analysis  # noqa: E402
import concepts  # noqa: E402
from provider import _extract_json  # noqa: E402


class ToolTests(unittest.TestCase):
    def test_metrics_and_confusion(self):
        gt = ["a", "a", "b", "b"]
        pred = ["a", "b", "b", "b"]
        m = analysis.model_metrics(pred, gt, ["a", "b"])
        self.assertEqual(m["accuracy"], 0.75)
        self.assertEqual(m["rows"][0]["recall"], 0.5)
        self.assertEqual(analysis.confusion(gt, pred, ["a", "b"]), [[1, 1], [0, 2]])
        self.assertEqual(analysis.difference([[1, 1], [0, 2]], [[2, 0], [0, 2]]), [[1, -1], [0, 0]])

    def test_layout_range(self):
        lay = analysis.pca_layout([[0, 0, 1], [1, 0, 0], [0, 1, 0], [1, 1, 1]])
        self.assertEqual(len(lay), 4)
        self.assertTrue(all(0 <= v <= 1 for xy in lay for v in xy))

    def test_filter(self):
        patches = [{"id": "p1", "gt": "a", "image": "i1"}, {"id": "p2", "gt": "b", "image": "i2"}]
        preds = {"i1": "a", "i2": "a"}
        f = lambda **k: analysis.filter_patches(patches, [[0.1, 0.1], [0.9, 0.9]], preds, {"gt": [], "pred": [], **k})
        self.assertEqual(f(correctness="wrong"), ["p2"])
        self.assertEqual(f(region=[0, 0, 0.5, 0.5]), ["p1"])

    def test_extractor_separates(self):
        X = [[1, 0], [0.9, 0.1], [0, 1], [0.1, 0.9]]
        ex = concepts.train_extractor(X, [1, 1, 0, 0])
        s = concepts.score(ex, X)
        self.assertGreater(min(s[:2]), max(s[2:]))
        self.assertEqual(concepts.candidates(["a", "b", "c", "d"], s, {"a": "positive"}, {"min": 0, "max": 1})[-1:] != ["a"], True)

    def test_tcav(self):
        imgs = [{"id": "x", "gt": "a"}, {"id": "y", "gt": "b"}]
        t = analysis.tcav_scores(["x"], imgs, {"x": "b", "y": "b"}, ["a", "b"])
        self.assertEqual(t[1], {"class": "b", "score": 0.5, "baseline": 0.0})

    def test_extract_json(self):
        self.assertEqual(_extract_json('Sure:\n```json\n{"labels": {"0": "a"}}\n```'), {"labels": {"0": "a"}})


if __name__ == "__main__":
    unittest.main()
