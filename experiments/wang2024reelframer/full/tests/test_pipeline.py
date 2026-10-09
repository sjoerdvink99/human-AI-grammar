import unittest
from unittest import mock

from systemx import pipeline as P

SCRIPT = """[Newsroom, morning]
ANNA: The city will plant 10,000 trees by 2027.
BEN: Wait, why so many?
ANNA: Because summer temperatures rose 2 degrees in a decade."""

INFO = ["The city plans 10,000 new trees by 2027", "Temperatures rose 2 degrees in ten years", "Cost is 5 million"]


class ToolSteps(unittest.TestCase):
    def test_parse_turns(self):
        turns = P.parse_turns(SCRIPT)
        self.assertEqual([t["speaker"] for t in turns], ["ANNA", "BEN", "ANNA"])

    def test_match_keeps_only_verbatim_quotes(self):
        fake = {"matches": [
            {"info_index": 0, "quotes": ["The city will plant 10,000 trees by 2027."]},
            {"info_index": 1, "quotes": ["summer temperatures rose 2 degrees", "an invented quote"]},
            {"info_index": 9, "quotes": ["Wait"]},
        ]}
        with mock.patch.object(P, "call_model", return_value=fake):
            spans = P.match_information(INFO, SCRIPT)
        self.assertEqual([s["info_index"] for s in spans], [0, 1])
        for s in spans:
            self.assertEqual(SCRIPT[s["start"]:s["end"]], s["text"])
        h = P.translate_highlights(SCRIPT, spans, len(INFO))
        self.assertEqual("".join(seg["text"] for seg in h["segments"]), SCRIPT)
        self.assertEqual(h["missing"], [2])

    def test_sanitize_svg_bw(self):
        svg = '<svg width="10"><script>alert(1)</script><rect onclick="x()" fill="red" width="5" height="5"/></svg>'
        out = P.sanitize_svg("here:\n" + svg, bw=True, w=540, h=960)
        self.assertNotIn("script", out)
        self.assertNotIn("onclick", out)
        self.assertIn('feColorMatrix type="saturate" values="0"', out)

    def test_shots_one_per_turn(self):
        vd = {"characters": [{"name": "Anna", "appearance": "a", "costume": "c", "props": "p"}],
              "backgrounds": [{"name": "Newsroom", "description": "desk"}]}
        fake = {"shots": [{"turn": 1, "shot_type": "close-up", "expression": "smile", "gesture": "point",
                           "action": "talks", "background": "Newsroom"}]}
        with mock.patch.object(P, "call_model", return_value=fake):
            shots = P.generate_shot_descriptions(SCRIPT, vd)
        self.assertEqual(len(shots), 3)
        prompts = P.compose_shot_image_prompts(shots, vd)
        self.assertIn("wearing c", prompts[0]["prompt"])
        sb = P.compose_storyboard(shots, {"1": "a.svg"})
        self.assertEqual(sb["panels"][0]["image"], "a.svg")
        self.assertIsNone(sb["panels"][1]["image"])


if __name__ == "__main__":
    unittest.main()
