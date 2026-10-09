"""Deterministic recommendation tools shared by process 1 and process 5.

  select    criteria + mitosis_scores (+ recommendation_settings)
            -> local_recommendations*, hpf_recommendations*, cell_recommendations*
  rank      recommendations -> recommendation_ranks*
  translate recommendations + ranks + criteria -> verbal_explanations*
"""
from __future__ import annotations

from dataclasses import asdict, dataclass, fields


@dataclass
class Settings:
    """recommendation_settings: instruction record."""
    weight_mitosis: float = 0.6
    weight_proliferation: float = 0.25
    weight_cellularity: float = 0.15
    mitosis_threshold: float = 0.5
    region_size: int = 2          # local region = region_size x region_size HPF tiles
    n_regions: int = 3
    n_hpf: int = 10
    max_cells: int = 100

    @classmethod
    def from_dict(cls, d: dict | None) -> "Settings":
        s = cls()
        for f in fields(cls):
            if d and f.name in d and d[f.name] is not None:
                cast = int if f.type in ("int", int) else float
                setattr(s, f.name, cast(float(d[f.name])))
        s.validate()
        return s

    def validate(self) -> None:
        for w in ("weight_mitosis", "weight_proliferation", "weight_cellularity"):
            v = getattr(self, w)
            if not 0 <= v <= 10:
                raise ValueError(f"{w} must be between 0 and 10")
        if self.weight_mitosis + self.weight_proliferation + self.weight_cellularity <= 0:
            raise ValueError("at least one weight must be positive")
        if not 0 <= self.mitosis_threshold <= 1:
            raise ValueError("mitosis_threshold must be in [0, 1]")
        if not 1 <= self.region_size <= 6:
            raise ValueError("region_size must be 1–6")
        if not 1 <= self.n_regions <= 20 or not 1 <= self.n_hpf <= 100 or not 1 <= self.max_cells <= 1000:
            raise ValueError("counts out of range")
        self.region_size, self.n_regions = int(self.region_size), int(self.n_regions)
        self.n_hpf, self.max_cells = int(self.n_hpf), int(self.max_cells)

    def to_dict(self) -> dict:
        return asdict(self)


def _tile_scores(criteria: dict, mitosis_scores: list[dict], s: Settings) -> dict[str, dict]:
    rows = {r["tile_id"]: dict(r) for r in criteria["rows"]}
    for r in rows.values():
        r["_mit_n"], r["_mit_sum"], r["_mit_max"] = 0, 0.0, 0.0
    for m in mitosis_scores:
        r = rows.get(m["tile_id"])
        if r is None:
            continue
        r["_mit_max"] = max(r["_mit_max"], m["score"])
        if m["score"] >= s.mitosis_threshold:
            r["_mit_n"] += 1
            r["_mit_sum"] += m["score"]
    max_sum = max((r["_mit_sum"] for r in rows.values()), default=0) or 1
    max_cells = max((r["cell_count"] or 0 for r in rows.values()), default=0) or 1
    wsum = s.weight_mitosis + s.weight_proliferation + s.weight_cellularity
    for r in rows.values():
        comp = {
            "mitosis": s.weight_mitosis * r["_mit_sum"] / max_sum,
            "proliferation": s.weight_proliferation * (r["proliferation"] or 0),
            "cellularity": s.weight_cellularity * (r["cell_count"] or 0) / max_cells,
        }
        r["_components"] = comp
        r["_score"] = sum(comp.values()) / wsum
    return rows


def select(criteria: dict, mitosis_scores: list[dict], settings: Settings) -> dict:
    rows = _tile_scores(criteria, mitosis_scores, settings)
    by_pos = {(r["row"], r["col"]): r for r in rows.values()}
    n_rows = max((r["row"] for r in rows.values()), default=-1) + 1
    n_cols = max((r["col"] for r in rows.values()), default=-1) + 1
    k = min(settings.region_size, max(n_rows, 1), max(n_cols, 1))

    windows = []
    for r0 in range(0, max(n_rows - k + 1, 1)):
        for c0 in range(0, max(n_cols - k + 1, 1)):
            cells = [by_pos.get((r0 + i, c0 + j)) for i in range(k) for j in range(k)]
            cells = [c for c in cells if c]
            if not cells:
                continue
            score = sum(c["_score"] for c in cells) / (k * k)
            windows.append((score, r0, c0, cells))
    windows.sort(key=lambda w: -w[0])

    local, used = [], set()
    for score, r0, c0, cells in windows:
        ids = {c["tile_id"] for c in cells}
        if ids & used:
            continue
        used |= ids
        x0 = min(c["x"] for c in cells)
        y0 = min(c["y"] for c in cells)
        x1 = max(c["x"] + c["w"] for c in cells)
        y1 = max(c["y"] + c["h"] for c in cells)
        local.append({
            "id": f"L{r0}-{c0}-{k}", "x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0,
            "score": round(score, 4), "tiles": sorted(ids),
            "n_mitoses": sum(c["_mit_n"] for c in cells),
            "max_mitosis": round(max(c["_mit_max"] for c in cells), 3),
            "mean_proliferation": round(sum(c["proliferation"] or 0 for c in cells) / len(cells), 3),
        })
        if len(local) >= settings.n_regions:
            break

    region_of = {t: L["id"] for L in local for t in L["tiles"]}
    ranked_tiles = sorted(rows.values(), key=lambda r: -r["_score"])
    hpf_ids = [r["tile_id"] for r in ranked_tiles[: settings.n_hpf]]
    hpf_ids += [t for L in local for t in L["tiles"] if t not in hpf_ids]
    hpf = []
    for tid in hpf_ids:
        r = rows[tid]
        hpf.append({
            "id": tid, "x": r["x"], "y": r["y"], "w": r["w"], "h": r["h"],
            "score": round(r["_score"], 4), "region_id": region_of.get(tid),
            "n_mitoses": r["_mit_n"], "max_mitosis": round(r["_mit_max"], 3),
            "proliferation": r["proliferation"], "cell_count": r["cell_count"],
            "components": {k_: round(v, 4) for k_, v in r["_components"].items()},
        })

    cand = sorted((m for m in mitosis_scores if m["score"] >= settings.mitosis_threshold),
                  key=lambda m: -m["score"])[: settings.max_cells]
    cell = [{"id": m["cell_id"], "x": m["x"], "y": m["y"], "score": m["score"],
             "tile_id": m["tile_id"]} for m in cand]
    return {"local": local, "hpf": hpf, "cell": cell}


def rank(recs: dict) -> list[dict]:
    """recommendation_ranks: rank 1 = most recommended, per level."""
    out = []
    for level in ("local", "hpf", "cell"):
        ordered = sorted(recs[level], key=lambda r: (-r["score"], r["id"]))
        for i, r in enumerate(ordered, 1):
            out.append({"level": level, "id": r["id"], "rank": i, "of": len(ordered)})
    return out


def _pct(value: float, population: list[float]) -> int:
    if not population:
        return 0
    return round(100 * sum(1 for p in population if p < value) / len(population))


def translate(recs: dict, ranks: list[dict], criteria: dict, settings: Settings) -> list[dict]:
    """verbal_explanations: one templated sentence group per recommendation."""
    rk = {(r["level"], r["id"]): r for r in ranks}
    rows = criteria["rows"]
    prolifs = [r["proliferation"] or 0 for r in rows]
    counts = [r["cell_count"] or 0 for r in rows]
    thr = settings.mitosis_threshold
    out = []
    for L in recs["local"]:
        r = rk[("local", L["id"])]
        text = (
            f"Region ranked #{r['rank']} of {r['of']}: {len(L['tiles'])} fields with "
            f"{L['n_mitoses']} mitotic candidate(s) scoring ≥ {thr:.2f}"
            + (f" (strongest {L['max_mitosis']:.2f})" if L["n_mitoses"] else "")
            + f" and mean proliferation {L['mean_proliferation']:.2f}."
        )
        out.append({"level": "local", "id": L["id"], "text": text})
    names = {"mitosis": "mitotic activity", "proliferation": "proliferation", "cellularity": "cell density"}
    for H in recs["hpf"]:
        r = rk[("hpf", H["id"])]
        driver = max(H["components"], key=H["components"].get)
        text = (
            f"Field {H['id']} ranked #{r['rank']} of {r['of']}. "
            f"{H['n_mitoses']} mitotic candidate(s) ≥ {thr:.2f}"
            + (f", strongest {H['max_mitosis']:.2f}" if H["n_mitoses"] else "")
            + f"; proliferation {H['proliferation'] or 0:.2f} "
            f"(above {_pct(H['proliferation'] or 0, prolifs)}% of fields); "
            f"{H['cell_count'] or 0} cells (above {_pct(H['cell_count'] or 0, counts)}% of fields). "
            f"Main reason: {names[driver]}."
        )
        out.append({"level": "hpf", "id": H["id"], "text": text})
    scores = [c["score"] for c in recs["cell"]]
    per_tile: dict[str, int] = {}
    for c in recs["cell"]:
        per_tile[c["tile_id"]] = per_tile.get(c["tile_id"], 0) + 1
    for C in recs["cell"]:
        r = rk[("cell", C["id"])]
        others = per_tile[C["tile_id"]] - 1
        text = (
            f"Candidate ranked #{r['rank']} of {r['of']}: mitosis score {C['score']:.2f}, "
            f"higher than {_pct(C['score'], scores)}% of recommended candidates. "
            f"Field {C['tile_id']} has {others} other recommended candidate(s)."
        )
        out.append({"level": "cell", "id": C["id"], "text": text})
    return out
