import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))

import hierarchy as h  # noqa: E402
import generation as g  # noqa: E402

PREFIXES = {k: f"<{k} examples>" for k in ["title", "characters", "plot", "location", "dialogue"]}
CHARS = [{"name": "Mara Voss", "description": "A guard."}, {"name": "Dr. Lin", "description": "A curator."}]
SCENES = [
    {"place": "The gallery", "plot_element": "Exposition", "beat": "Mara patrols."},
    {"place": "The office", "plot_element": "Conflict", "beat": "Mara confronts Dr. Lin."},
    {"place": "the Gallery", "plot_element": "Climax", "beat": "The painting changes."},
]


class ToolSteps(unittest.TestCase):
    def test_title_prompt_contains_prefix_and_log_line(self):
        p = h.compose_title_prompt("A guard sees paintings change.", PREFIXES)
        self.assertIn("<title examples>", p)
        self.assertIn("A guard sees paintings change.", p)

    def test_extract_location_names_unique_in_order(self):
        self.assertEqual(h.extract_location_names(SCENES), ["The gallery", "The office"])

    def test_match_scene_characters_by_first_or_full_name(self):
        m = h.match_scene_characters(SCENES, CHARS)
        self.assertEqual(m[0]["characters"], ["Mara Voss"])
        self.assertEqual(m[1]["characters"], ["Mara Voss", "Dr. Lin"])
        self.assertEqual(m[2]["characters"], [])

    def test_dialogue_prompts_one_per_scene_with_location(self):
        locs = [{"name": "The gallery", "description": "Dim and long."}]
        m = h.match_scene_characters(SCENES, CHARS)
        ps = h.compose_dialogue_prompts("ll", "T", SCENES, locs, m, CHARS, PREFIXES)
        self.assertEqual(len(ps), 3)
        self.assertIn("Dim and long.", ps[0])
        self.assertIn("Dim and long.", ps[2])  # case-insensitive place match

    def test_compose_script(self):
        s = h.compose_script("Night Shift", SCENES, [], ["MARA\nHello.", "", ""])
        self.assertTrue(s.startswith("NIGHT SHIFT"))
        self.assertIn("SCENE 2. THE OFFICE", s)
        self.assertIn("MARA\nHello.", s)


class OutputValidation(unittest.TestCase):
    def test_parse_characters_from_fenced_json(self):
        out = g._parse_characters('```json\n[{"name":"A","description":"x"},{"name":"a","description":"dup"}]\n```')
        self.assertEqual(out, [{"name": "A", "description": "x"}])

    def test_parse_scenes_rejects_missing_place(self):
        with self.assertRaises(ValueError):
            g._parse_scenes('[{"place":"","beat":"x"}]')

    def test_parse_title_strips_label(self):
        self.assertEqual(g._parse_title('Title: "Night Shift"\n'), "Night Shift")


if __name__ == "__main__":
    unittest.main()
