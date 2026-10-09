"""Tests for the deterministic tool steps (tool_1..tool_3) and model-output validation."""
import os
import sys
import tempfile
import unittest

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))

import geometry  # noqa: E402
import models  # noqa: E402
from llm import _extract_json  # noqa: E402


class TestValidation(unittest.TestCase):
    def test_key_mask_must_contain_positive_points(self):
        poly = [[0, 0], [10, 0], [10, 10], [0, 10]]
        ok, issues = models.validate_key_mask(poly, {"pos": [[5, 5]], "neg": []}, 100, 100)
        self.assertEqual(issues, [])
        _, issues = models.validate_key_mask(poly, {"pos": [[50, 50]], "neg": []}, 100, 100)
        self.assertTrue(any("outside" in i for i in issues))
        _, issues = models.validate_key_mask(poly, {"pos": [[5, 5]], "neg": [[5, 5]]}, 100, 100)
        self.assertTrue(any("negative" in i for i in issues))

    def test_degenerate_polygon_rejected(self):
        poly, issues = models.validate_key_mask([[1, 1], [2, 2]], {"pos": []}, 100, 100)
        self.assertIsNone(poly)

    def test_json_extraction(self):
        self.assertEqual(_extract_json('```json\n{"a": 1}\n```'), {"a": 1})
        self.assertEqual(_extract_json('sure: {"a": [1,2]} done'), {"a": [1, 2]})


class TestGeometry(unittest.TestCase):
    def setUp(self):
        # one camera at the origin looking down +z, a cube of scene points 4 units ahead
        self.K = np.array([[100, 0, 50], [0, 100, 50], [0, 0, 1.0]])
        rng = np.random.default_rng(0)
        cube = rng.uniform(-0.5, 0.5, (400, 3)) + [0, 0, 4]
        floor = np.c_[rng.uniform(-3, 3, 400), np.full(400, 0.5), rng.uniform(2, 8, 400)]
        self.cloud = {"points": np.r_[cube, floor].tolist(), "colors": [[1, 1, 1]] * 800,
                      "observations": [{"0": 0, "1": 0}] * 800}
        self.cams = {"width": 100, "height": 100, "K": self.K.tolist(),
                     "poses": {"0": {"R": np.eye(3).tolist(), "t": [0, 0, 0]},
                               "1": {"R": np.eye(3).tolist(), "t": [0.1, 0, 0]}}}

    def test_lift_fuse_box(self):
        # mask covering the cube's projection: x,y in [-0.5,0.5] at z in [3.5,4.5] -> pixels ~[36,64]
        poly = [[38, 38], [62, 38], [62, 62], [38, 62]]
        masks = {"0:cube": poly, "1:cube": [[40, 38], [64, 38], [64, 62], [40, 62]]}
        depths = {"0": [[0.5] * 4] * 4, "1": [[0.5] * 4] * 4}
        fp = geometry.tool_3_translate(masks, depths, self.cams, self.cloud, stride=4)
        self.assertIn("0:cube", fp)
        self.assertTrue(len(fp["0:cube"]["points"]) > 0)
        oc = geometry.tool_3_execute(fp, self.cloud)
        boxes = geometry.tool_3_extract(oc)
        c = boxes["cube"]["center"]
        self.assertAlmostEqual(c[2], 4.0, delta=0.6)
        self.assertEqual(len(boxes["cube"]["corners"]), 8)


class TestFrames(unittest.TestCase):
    def test_demo_extract_and_reconstruct(self):
        from app import tool_1_extract_frames
        from demo import render_demo
        import sfm
        with tempfile.TemporaryDirectory() as d:
            v = render_demo(os.path.join(d, "v.mp4"), n_frames=24)
            names, imgs = tool_1_extract_frames(v, os.path.join(d, "frames"), max_frames=12)
            self.assertEqual(len(names), 12)
            cams, cloud = sfm.tool_2_reconstruct(imgs)
            self.assertGreaterEqual(len(cams["poses"]), 10)
            self.assertGreater(len(cloud["points"]), 500)


if __name__ == "__main__":
    unittest.main()
