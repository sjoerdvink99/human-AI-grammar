"""labeled_examples_1: reference meshes whose segments are labeled functional or aesthetic.

The library is generated procedurally (8 object families x 3 variants). Each example is run through
the same standardise -> extract -> decompose pipeline as user meshes, and each resulting segment is
labeled by the majority (area-weighted) label of the known parts it covers. Cached to data/."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from .classify import segment_features
from .segmentation import decompose, estimate_segment_count, spectrum
from .shapes import FAMILIES, build
from .standardize import standardize

CACHE = Path(__file__).resolve().parent.parent / "data" / "labeled_examples.json"
VARIANTS = 3
VERSION = 3


def _labeled_example(family: str, seed: int) -> dict:
    mesh, parts, part_labels = build(family, seed)
    mesh2, _ = standardize(mesh)
    # standardise only subdivides example meshes (they are built below MAX_FACES); tile part labels to match
    reps = len(mesh2.faces) // len(mesh.faces)
    parts_arr = np.array(parts)
    parts2 = np.tile(parts_arr, reps) if reps > 1 else parts_arr
    assert len(parts2) == len(mesh2.faces)
    spec = spectrum(mesh2)
    k, _ = estimate_segment_count(spec)
    seg = decompose(mesh2, spec, k)
    feats = segment_features(mesh2, spec, seg)
    area = mesh2.face_areas()
    for f in feats:
        m = seg == f["segment"]
        votes: dict[str, float] = {}
        part_votes: dict[str, float] = {}
        for p, a in zip(parts2[m], area[m]):
            lab = part_labels.get(p, "aesthetic")
            votes[lab] = votes.get(lab, 0) + a
            part_votes[p] = part_votes.get(p, 0) + a
        f["label"] = max(votes, key=votes.get)
        f["part"] = max(part_votes, key=part_votes.get)
    return {"name": f"{family}_{seed}", "family": family, "segment_count": int(k), "segments": feats}


def load_labeled_examples(rebuild: bool = False) -> list[dict]:
    if CACHE.exists() and not rebuild:
        data = json.loads(CACHE.read_text())
        if data.get("version") == VERSION:
            return data["examples"]
    examples = [_labeled_example(fam, 100 + i) for fam in FAMILIES for i in range(VARIANTS)]
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    CACHE.write_text(json.dumps({"version": VERSION, "examples": examples}))
    return examples
