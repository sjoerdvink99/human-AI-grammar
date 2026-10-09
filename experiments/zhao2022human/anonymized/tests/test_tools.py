"""Unit tests for the deterministic tool steps. Run: .venv/bin/python -m unittest discover tests"""
import tempfile
import unittest
from pathlib import Path

import numpy as np

from backend import dataset, tools
from backend.provider import _extract_json


class ToolTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.images = dataset.generate(self.tmp / "img", per_class=2, seed=1)

    def test_decompose_and_extract_roundtrip(self):
        patches = tools.decompose(self.images, self.tmp / "img", self.tmp / "p", grid=2)
        self.assertEqual(len(patches), 4 * len(self.images))
        back = tools.extract_images(patches[:5], self.images)
        self.assertEqual({i["id"] for i in back}, {p["image_id"] for p in patches[:5]})

    def test_project_normalized(self):
        xy = tools.project(np.random.default_rng(0).random((30, 15)))
        self.assertEqual(xy.shape, (30, 2))
        self.assertAlmostEqual(xy.min(), 0.0)
        self.assertAlmostEqual(xy.max(), 1.0)

    def test_confusion_and_impact(self):
        for k, img in enumerate(self.images):
            img["pred_label"] = img["true_label"] if k else "circle" if img["true_label"] != "circle" else "square"
        cm = tools.confusion_matrix(self.images, dataset.CLASSES)
        self.assertEqual(sum(map(sum, cm["matrix"])), len(self.images))
        patches = tools.decompose(self.images, self.tmp / "img", self.tmp / "p")
        scores = {p["id"]: 1.0 if p["image_id"] == self.images[0]["id"] else 0.0 for p in patches}
        sel = tools.select_concept_patches(patches, scores, 0.5)
        ids = {i["id"] for i in tools.extract_images(sel, self.images)}
        _, table = tools.evaluate_concept_impact(self.images, patches, scores, ids, dataset.CLASSES)
        self.assertEqual(table[-1]["n_with"], 1)
        self.assertEqual(table[-1]["acc_with"], 0.0)
        self.assertEqual(table[-1]["acc_without"], 1.0)

    def test_expand(self):
        patches = tools.decompose(self.images[:1], self.tmp / "img", self.tmp / "p")
        aug = tools.expand([{"patch_id": patches[0]["id"], "label": "positive"}], self.tmp / "p", self.tmp / "a")
        self.assertEqual(len(aug), 1 + len(tools.AUGMENTATIONS))
        self.assertTrue(all(a["label"] == "positive" for a in aug))

    def test_extract_json(self):
        self.assertEqual(_extract_json('Sure:\n```json\n{"a": 1}\n```'), {"a": 1})
        self.assertEqual(_extract_json('x {"b": [1,2]} y'), {"b": [1, 2]})


if __name__ == "__main__":
    unittest.main()
