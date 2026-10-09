import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from s2f.classify import ExampleIndex, assign, match, segment_features  # noqa: E402
from s2f.examples import load_labeled_examples  # noqa: E402
from s2f.llm import extract_json  # noqa: E402
from s2f.mesh import parse_obj, subdivide_midpoint, to_obj  # noqa: E402
from s2f.segmentation import decompose, estimate_segment_count, spectrum  # noqa: E402
from s2f.shapes import build  # noqa: E402
from s2f.standardize import MAX_FACES, MIN_FACES, standardize, to_original_units  # noqa: E402
from s2f.stylize import apply_program, validate_program  # noqa: E402


class Pipeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        mesh, _, _ = build("mug", 7)
        cls.mesh_1 = parse_obj(to_obj(mesh))
        cls.mesh_2, cls.report = standardize(cls.mesh_1)
        cls.spec = spectrum(cls.mesh_2)

    def test_tool1_standardize_range_and_roundtrip(self):
        self.assertTrue(MIN_FACES <= len(self.mesh_2.faces) <= MAX_FACES)
        self.assertAlmostEqual(self.mesh_2.vertices[:, 1].min(), 0.0, places=9)
        back = to_original_units(self.mesh_2)
        np.testing.assert_allclose(back.vertices.min(0), self.mesh_1.vertices.min(0), atol=1e-9)

    def test_tool1_decimates_dense_mesh(self):
        dense, _, _ = subdivide_midpoint(self.mesh_1)
        dense, _, _ = subdivide_midpoint(dense)
        m2, rep = standardize(dense)
        self.assertLessEqual(len(m2.faces), MAX_FACES)
        self.assertIn("decimated", rep["steps"][0])

    def test_z_up(self):
        m = self.mesh_1.copy()
        m.vertices = np.stack([m.vertices[:, 0], -m.vertices[:, 2], m.vertices[:, 1]], 1)
        m2, _ = standardize(m, "z")
        key = lambda v: v[np.lexsort(np.round(v, 6).T)]  # vertex order differs after welding
        np.testing.assert_allclose(key(m2.vertices), key(self.mesh_2.vertices), atol=1e-9)
        np.testing.assert_allclose(to_original_units(m2).vertices.min(0), m.vertices.min(0), atol=1e-9)

    def test_tool2_extract_decompose(self):
        k, _ = estimate_segment_count(self.spec)
        self.assertTrue(2 <= k <= 15)
        seg = decompose(self.mesh_2, self.spec, k)
        self.assertEqual(len(seg), len(self.mesh_2.faces))
        self.assertEqual(set(np.unique(seg)), set(range(seg.max() + 1)))

    def test_tool2_match_assign(self):
        ex = load_labeled_examples()
        idx = ExampleIndex(ex)
        seg = decompose(self.mesh_2, self.spec, 6)
        feats = segment_features(self.mesh_2, self.spec, seg)
        m = match(feats, idx)
        labels = assign(feats, m)
        self.assertEqual(len(labels), seg.max() + 1)
        self.assertTrue(all(l["label"] in ("functional", "aesthetic") for l in labels))
        # the segment resting on the build plate is functional
        bottom = min(feats, key=lambda f: f["features"]["rel_height"])
        self.assertEqual(labels[bottom["segment"]]["label"], "functional")

    def test_model_output_validation_enforces_aesthetic_only(self):
        labels = {0: "aesthetic", 1: "functional"}
        prog, warnings = validate_program({"base_color": "#123456", "segments": [
            {"id": 1, "pattern": "noise", "amplitude": 1}, {"id": 0, "pattern": "lava", "amplitude": 9, "color": "red"}]}, labels)
        self.assertEqual([s["id"] for s in prog["segments"]], [0])
        self.assertEqual(prog["segments"][0]["pattern"], "noise")
        self.assertEqual(prog["segments"][0]["amplitude"], 1.0)
        self.assertEqual(prog["segments"][0]["color"], "#123456")
        self.assertTrue(any("functional" in w for w in warnings))

    def test_stylize_preserves_functional_geometry(self):
        seg = decompose(self.mesh_2, self.spec, 6)
        labels = {s: ("aesthetic" if s == 0 else "functional") for s in range(seg.max() + 1)}
        prog, _ = validate_program({"base_color": "#aaaaaa", "segments": [
            {"id": 0, "pattern": "cells", "amplitude": 1, "frequency": 10}]}, labels)
        mesh_3, fseg3, rep = apply_program(self.mesh_2, seg, labels, prog)
        self.assertEqual(rep["max_functional_deviation"], 0.0)
        self.assertTrue(rep["original_functional_vertices_unchanged"])
        self.assertGreater(rep["max_aesthetic_displacement_mm"], 0)
        self.assertEqual(len(fseg3), len(mesh_3.faces))

    def test_extract_json(self):
        self.assertEqual(extract_json('Sure:\n```json\n{"a": 1}\n```'), {"a": 1})
        self.assertEqual(extract_json('x {"a": {"b": 2}} y'), {"a": {"b": 2}})


if __name__ == "__main__":
    unittest.main()
