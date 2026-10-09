"""Walk through process 1 once via the HTTP API, covering every transformation."""
import numpy as np
from fastapi.testclient import TestClient

from backend.app import app
from backend.guidance import extract_negative_regions


def test_full_round_and_loop():
    with TestClient(app) as c:
        from backend import app as A

        s0 = c.get("/api/state").json()
        assert s0["step"] == "settings" and s0["version"] == 1

        # [human specify] settings -> tool_1 translate, model_2 train/evaluate, tool_2 select
        s1 = c.post("/api/round", json={"batch_size": 6, "n_components": 3, "epochs": 2}).json()
        rnd = s1["round"]
        assert s1["step"] == "annotate"
        assert len(rnd["candidates"]) == 6 and len(rnd["mixture"]) == 3
        assert len(rnd["scores"]) == 600 and sum(x["selected"] for x in rnd["scores"]) == 6

        # [human select]: an oracle clicks the spurious tag ("not here") and the image centre ("focus").
        ds = A.S.ds
        anns = {}
        for cand in rnd["candidates"]:
            ys, xs = np.nonzero(ds.tag_mask[cand["id"]])
            anns[cand["id"]] = {"neg": [[float(xs.mean()), float(ys.mean())]], "pos": [[32, 32]]}

        # [tool_2 extract] + [tool_2 evaluate]
        g = c.post("/api/guidance", json={"annotations": anns}).json()
        assert len(g["images"]) == 6 and g["loss"] > 0
        assert all(im["negative_region_pixels"] > 0 for im in g["images"])

        # [human specify] fine_tune_request = decline -> back to annotation
        assert c.post("/api/finetune", json={"confirm": False}).json()["step"] == "annotate"
        c.post("/api/guidance", json={"annotations": anns})

        # [human specify] confirm -> [model_1 train] -> loop: new candidates from classifier_2
        s2 = c.post("/api/finetune", json={"confirm": True}).json()
        assert s2["version"] == 2 and len(s2["history"]) == 2
        assert s2["round"]["classifier_version"] == 2
        new_ids = {x["id"] for x in s2["round"]["candidates"]}
        assert not new_ids & set(anns)  # annotated images are not selected again

        rows = c.get("/api/dataset?split=pool&limit=600").json()["rows"]
        assert sum(r["annotated_round"] is not None for r in rows) == 6


def test_negative_region_covers_tag():
    from backend.dataset import make_synthetic

    ds = make_synthetic(n_pretrain=0, n_pool=20, n_val=0, n_test=0)
    for i in range(20):
        ys, xs = np.nonzero(ds.tag_mask[i])
        r = extract_negative_regions(ds.images[i], [(xs.mean(), ys.mean())], 10, 60)
        assert (r & ds.tag_mask[i]).sum() / ds.tag_mask[i].sum() > 0.9
        assert r.sum() < 3 * ds.tag_mask[i].sum()
