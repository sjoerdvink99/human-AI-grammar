"""tool_1 extract: causal discovery (PC-stable with Fisher-z partial-correlation tests).

causal_settings_1 + dataset_1 -> causal_graph_1
"""
from __future__ import annotations

from itertools import combinations

import numpy as np
import pandas as pd
from scipy import stats

from .graph import CausalModel, Edge

MAX_COND_SET = 3  # bounds runtime; enough for datasets of ~5-25 attributes


def _partial_corr(corr: np.ndarray, i: int, j: int, cond: tuple[int, ...]) -> float:
    idx = [i, j, *cond]
    sub = corr[np.ix_(idx, idx)]
    try:
        prec = np.linalg.pinv(sub)
    except np.linalg.LinAlgError:
        return 0.0
    denom = np.sqrt(abs(prec[0, 0] * prec[1, 1]))
    if denom == 0:
        return 0.0
    return float(np.clip(-prec[0, 1] / denom, -0.999999, 0.999999))


def fisher_z_pvalue(corr: np.ndarray, n: int, i: int, j: int, cond: tuple[int, ...]) -> float:
    r = _partial_corr(corr, i, j, cond)
    dof = n - len(cond) - 3
    if dof <= 0:
        return 1.0
    z = 0.5 * np.log((1 + r) / (1 - r)) * np.sqrt(dof)
    return float(2 * (1 - stats.norm.cdf(abs(z))))


def pc(enc: pd.DataFrame, alpha: float, label: str | None = None) -> CausalModel:
    cols = list(enc.columns)
    p, n = len(cols), len(enc)
    x = enc.to_numpy(dtype=float)
    std = x.std(axis=0)
    std[std == 0] = 1
    corr = np.corrcoef((x - x.mean(axis=0)) / std, rowvar=False)
    corr = np.nan_to_num(corr)

    adj = {i: set(range(p)) - {i} for i in range(p)}
    sepset: dict[frozenset, set[int]] = {}

    # ---- skeleton (PC-stable) ----------------------------------------------
    depth = 0
    while depth <= MAX_COND_SET:
        snapshot = {i: set(a) for i, a in adj.items()}
        any_testable = False
        for i in range(p):
            for j in sorted(snapshot[i]):
                if j < i or j not in adj[i]:
                    continue
                for a, b in ((i, j), (j, i)):
                    others = sorted(snapshot[a] - {b})
                    if len(others) < depth:
                        continue
                    any_testable = True
                    removed = False
                    for cond in combinations(others, depth):
                        if fisher_z_pvalue(corr, n, a, b, cond) > alpha:
                            adj[i].discard(j)
                            adj[j].discard(i)
                            sepset[frozenset((i, j))] = set(cond)
                            removed = True
                            break
                    if removed:
                        break
        if not any_testable:
            break
        depth += 1

    # ---- orientation ------------------------------------------------------
    # directed[(i, j)] means i -> j ; undirected edges are those in adj with no orientation
    directed: set[tuple[int, int]] = set()

    def is_undirected(a: int, b: int) -> bool:
        return b in adj[a] and (a, b) not in directed and (b, a) not in directed

    def orient(a: int, b: int) -> bool:
        if (b, a) in directed or (a, b) in directed:
            return False
        directed.add((a, b))
        return True

    # unshielded colliders i -> k <- j
    for k in range(p):
        for i, j in combinations(sorted(adj[k]), 2):
            if j in adj[i]:
                continue
            if k not in sepset.get(frozenset((i, j)), set()):
                if (k, i) not in directed:
                    orient(i, k)
                if (k, j) not in directed:
                    orient(j, k)

    # the classification label is the outcome: every edge touching it points into it
    if label is not None and label in cols:
        li = cols.index(label)
        for nb in adj[li]:
            directed.discard((li, nb))
            directed.add((nb, li))

    # Meek rules R1, R2 until fixpoint
    changed = True
    while changed:
        changed = False
        for a in range(p):
            for b in adj[a]:
                if (a, b) not in directed:
                    continue
                for c in adj[b]:
                    # R1: a -> b - c, a and c non-adjacent  =>  b -> c
                    if c != a and c not in adj[a] and is_undirected(b, c):
                        changed |= orient(b, c)
                    # R2: a -> b -> c and a - c  =>  a -> c
                    if (b, c) in directed and is_undirected(a, c):
                        changed |= orient(a, c)

    # ---- assemble, breaking any directed cycles from conflicting tests ------
    model = CausalModel(nodes=cols)
    pairs = []
    for i in range(p):
        for j in adj[i]:
            if j > i:
                pairs.append((abs(corr[i, j]), i, j))
    pairs.sort(reverse=True)
    for _, i, j in pairs:
        if (i, j) in directed:
            s, t, d = i, j, True
        elif (j, i) in directed:
            s, t, d = j, i, True
        else:
            s, t, d = i, j, False
        if d and model.has_directed_path(cols[t], cols[s]):
            if not model.has_directed_path(cols[s], cols[t]):
                s, t = t, s  # flip to keep the graph acyclic
            else:
                d = False
        model.edges.append(Edge(cols[s], cols[t], directed=d))
    return model
