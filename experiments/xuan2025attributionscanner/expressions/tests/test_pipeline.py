import numpy as np

from backend import data
from backend.classifier import SmallCNN, train
from backend.pipeline import (run_process_1_and_2, tool5_select_slice, tool5_translate_heatmap,
                              tool6_evaluate_spuriousness, tool7_modify_corrupt, tool7_select_targets,
                              tool7_train)


def _setup():
    pre = data.synthetic(300, 0.95, seed=3)
    ds = data.synthetic(120, None, seed=7)
    clf, _ = train(SmallCNN(3), pre.images, pre.labels, epochs=2)
    return ds, clf


def test_all_processes():
    ds, clf = _setup()
    a = run_process_1_and_2(1, clf, ds.images, ds.labels, ds.classes, k=5)
    n = len(ds.images)
    # process 1
    assert a.features.shape[0] == n and a.masks.shape == (n, 64, 64)
    assert 0 <= a.masks.min() and a.masks.max() <= 1
    assert a.positions.shape == (n, 2) and set(a.memberships.tolist()) == set(range(5))
    # process 2
    assert len(a.metrics) == 5 and sum(m["size"] for m in a.metrics) == n
    assert len(a.mosaic["points"]) == n and len(a.mosaic["regions"]) == 5
    assert all(s["png"][:4] == b"\x89PNG" for s in a.summaries.values())
    # process 3
    idx = tool5_select_slice(0, a.memberships, n)
    assert idx and tool5_translate_heatmap(ds.images[idx[0]], a.masks[idx[0]])[:4] == b"\x89PNG"
    # process 4
    assert all(v is None for v in tool6_evaluate_spuriousness({}, a.regions).values())
    ann = {0: {"verdict": "spurious"}, 1: {"verdict": "core"}}
    scores = tool6_evaluate_spuriousness(ann, a.regions)
    assert scores[0] == 1.0 and scores[1] == 0.0
    assert all(0 <= v <= 1 for v in scores.values())
    # process 5
    targets = tool7_select_targets(scores, ann, 0.99)
    assert 0 in targets and 1 not in targets
    corrupted, hit = tool7_modify_corrupt(ds.images, a.masks, a.memberships, targets)
    assert hit.sum() == np.isin(a.memberships, targets).sum()
    assert not np.array_equal(corrupted[hit], ds.images[hit])
    assert np.array_equal(corrupted[~hit], ds.images[~hit])
    clf2, log = tool7_train(clf, corrupted, ds.labels, epochs=1)
    assert clf2 is not clf and len(log) == 1
