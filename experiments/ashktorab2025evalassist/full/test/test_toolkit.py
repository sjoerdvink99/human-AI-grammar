import csv
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "toolkit"))
os.environ["SYSTEMX_FAKE_MODEL"] = "1"
import systemx_eval as tk  # noqa: E402


class ToolkitTest(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()

    def write(self, name, content):
        p = os.path.join(self.dir, name)
        with open(p, "w", encoding="utf-8") as f:
            f.write(content)
        return p

    def read_csv(self, p):
        with open(p, encoding="utf-8") as f:
            return list(csv.DictReader(f))

    def test_direct(self):
        c = self.write("c.json", json.dumps({"type": "direct", "name": "U", "description": "d", "context_fields": ["q"],
                                             "options": [{"name": "Yes"}, {"name": "No"}]}))
        d = self.write("d.csv", "response,q,expected\nhello,what,Yes\nbye,what,No\n")
        out = os.path.join(self.dir, "o.csv")
        tk.main(["--criteria", c, "--data", d, "--out", out])
        rows = self.read_csv(out)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["judgment"], "Yes")
        self.assertEqual(rows[0]["positional_bias"], "True")
        self.assertEqual(rows[1]["agreement"], "False")

    def test_pairwise(self):
        c = self.write("c.json", json.dumps({"type": "pairwise", "name": "U", "description": "d"}))
        d = self.write("d.csv", "group,response\n1,a\n1,b\n1,c\n2,x\n2,y\n")
        out = os.path.join(self.dir, "o.csv")
        tk.main(["--criteria", c, "--data", d, "--out", out])
        rows = self.read_csv(out)
        self.assertEqual(len(rows), 5)
        self.assertEqual({r["group"] for r in rows}, {"1", "2"})

    def test_prompt_parity_options_json(self):
        p = tk.direct_score_prompt({"name": "n", "description": "d"}, [{"name": "Yes"}, {"name": "No"}], {}, "r", "a")
        self.assertIn('OPTIONS_JSON: ["Yes","No"]', p)


if __name__ == "__main__":
    unittest.main()
