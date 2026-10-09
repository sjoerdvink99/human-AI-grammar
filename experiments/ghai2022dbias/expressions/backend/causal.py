"""Causal tools.

tool_1 extract  -> pc_algorithm      (dataset + causal_settings -> causal_graph)
tool_2 train    -> train_model       (dataset + causal_graph   -> causal_model)
tool_3 evaluate -> score_model       (dataset + causal_model_2 -> bic_change)
tool_4 extract  -> all_paths         (refined_causal_model + endpoints -> causal_paths*)
tool_5 execute  -> debias_dataset    (dataset + debiased_causal_model -> debiased_dataset)
"""
from __future__ import annotations

from itertools import combinations

import numpy as np
import pandas as pd
from scipy.stats import norm

from store import Encoded, encode

# ---------------------------------------------------------------- tool_1 extract: PC algorithm


def _partial_corr(C: np.ndarray, i: int, j: int, S: tuple[int, ...]) -> float:
    idx = [i, j, *S]
    sub = C[np.ix_(idx, idx)]
    P = np.linalg.pinv(sub)
    denom = np.sqrt(abs(P[0, 0] * P[1, 1]))
    if denom == 0:
        return 0.0
    r = -P[0, 1] / denom
    return float(np.clip(r, -0.999999, 0.999999))


def _fisher_z_pvalue(r: float, n: int, k: int) -> float:
    dof = n - k - 3
    if dof <= 0:
        return 1.0
    z = 0.5 * np.log((1 + r) / (1 - r)) * np.sqrt(dof)
    return float(2 * (1 - norm.cdf(abs(z))))


def pc_algorithm(enc: Encoded, alpha: float = 0.05, max_cond: int = 3, roots: list[str] | None = None) -> dict:
    """Constraint-based discovery with Fisher-z partial-correlation tests. Returns a CPDAG."""
    X = enc.matrix
    n, p = X.shape
    std = X.std(axis=0)
    std[std == 0] = 1
    C = np.corrcoef((X - X.mean(axis=0)) / std, rowvar=False)
    C = np.nan_to_num(C)
    adj = np.ones((p, p), dtype=bool)
    np.fill_diagonal(adj, False)
    sepset: dict[tuple[int, int], tuple[int, ...]] = {}

    for level in range(max_cond + 1):
        changed = False
        for i in range(p):
            for j in range(p):
                if i == j or not adj[i, j]:
                    continue
                neighbors = [k for k in range(p) if adj[i, k] and k != j]
                if len(neighbors) < level:
                    continue
                for S in combinations(neighbors, level):
                    pval = _fisher_z_pvalue(_partial_corr(C, i, j, S), n, level)
                    if pval > alpha:
                        adj[i, j] = adj[j, i] = False
                        sepset[(i, j)] = sepset[(j, i)] = S
                        changed = True
                        break
        if not changed and level > 0 and all(adj[i].sum() - 1 < level for i in range(p)):
            break

    # G[i, j] and G[j, i] -> undirected; only G[i, j] -> i -> j
    G = adj.copy()
    root_idx = {enc.columns.index(r) for r in (roots or []) if r in enc.columns}

    def orient(a: int, b: int) -> None:
        if G[a, b] and G[b, a]:
            G[b, a] = False

    for r in root_idx:  # exogenous variables only send edges
        for k in range(p):
            if G[r, k] and G[k, r] and k not in root_idx:
                orient(r, k)

    # v-structures i -> k <- j
    for k in range(p):
        for i, j in combinations([x for x in range(p) if adj[x, k]], 2):
            if adj[i, j]:
                continue
            if k not in sepset.get((i, j), ()):
                if k in root_idx:
                    continue
                if G[k, i] and G[i, k]:
                    orient(i, k)
                if G[k, j] and G[j, k]:
                    orient(j, k)

    # Meek rules 1 and 2
    changed = True
    while changed:
        changed = False
        for a in range(p):
            for b in range(p):
                if not (G[a, b] and not G[b, a]):
                    continue
                for c in range(p):
                    if c in (a, b):
                        continue
                    # R1: a -> b - c, a not adjacent c  =>  b -> c
                    if G[b, c] and G[c, b] and not (G[a, c] or G[c, a]):
                        orient(b, c)
                        changed = True
                    # R2: a -> b -> c and a - c  =>  a -> c
                    if G[b, c] and not G[c, b] and G[a, c] and G[c, a]:
                        orient(a, c)
                        changed = True

    edges = []
    for i in range(p):
        for j in range(p):
            if G[i, j] and not G[j, i]:
                edges.append({"source": enc.columns[i], "target": enc.columns[j], "directed": True})
            elif G[i, j] and i < j:
                edges.append({"source": enc.columns[i], "target": enc.columns[j], "directed": False})
    return {"nodes": enc.columns, "edges": edges}


# ---------------------------------------------------------------- linear SEM fitting and BIC


def _fit_node(X: np.ndarray, child: int, parents: list[int]) -> tuple[np.ndarray, float, float]:
    """OLS of child on parents. Returns (coefficients, intercept, rss)."""
    y = X[:, child]
    if not parents:
        return np.array([]), float(y.mean()), float(((y - y.mean()) ** 2).sum())
    A = np.column_stack([X[:, parents], np.ones(len(y))])
    coef, *_ = np.linalg.lstsq(A, y, rcond=None)
    rss = float(((y - A @ coef) ** 2).sum())
    return coef[:-1], float(coef[-1]), rss


def _bic(X: np.ndarray, parent_map: dict[int, list[int]]) -> float:
    n = X.shape[0]
    total = 0.0
    for v, parents in parent_map.items():
        _, _, rss = _fit_node(X, v, parents)
        total += n * np.log(max(rss, 1e-12) / n) + (len(parents) + 1) * np.log(n)
    return float(total)


def _parent_map(columns: list[str], edges: list[dict]) -> dict[int, list[int]]:
    idx = {c: i for i, c in enumerate(columns)}
    pm: dict[int, list[int]] = {i: [] for i in range(len(columns))}
    for e in edges:
        pm[idx[e["target"]]].append(idx[e["source"]])
    return pm


def topological_order(nodes: list[str], edges: list[dict]) -> list[str]:
    indeg = {n: 0 for n in nodes}
    out: dict[str, list[str]] = {n: [] for n in nodes}
    for e in edges:
        indeg[e["target"]] += 1
        out[e["source"]].append(e["target"])
    queue = [n for n in nodes if indeg[n] == 0]
    order = []
    while queue:
        n = queue.pop(0)
        order.append(n)
        for m in out[n]:
            indeg[m] -= 1
            if indeg[m] == 0:
                queue.append(m)
    if len(order) != len(nodes):
        raise ValueError("The causal model contains a cycle; causal models must be acyclic.")
    return order


def _reaches(edges: list[dict], a: str, b: str) -> bool:
    out: dict[str, list[str]] = {}
    for e in edges:
        out.setdefault(e["source"], []).append(e["target"])
    stack, seen = [a], set()
    while stack:
        n = stack.pop()
        if n == b:
            return True
        if n in seen:
            continue
        seen.add(n)
        stack.extend(out.get(n, []))
    return False


def fit_model(enc: Encoded, edges: list[dict]) -> dict:
    """Fit a linear structural equation per node; attach weights and total BIC."""
    columns = enc.columns
    topological_order(columns, edges)
    X = enc.matrix
    sd = X.std(axis=0)
    sd[sd == 0] = 1
    idx = {c: i for i, c in enumerate(columns)}
    pm = _parent_map(columns, edges)
    weights: dict[tuple[str, str], tuple[float, float]] = {}
    for v, parents in pm.items():
        coef, _, _ = _fit_node(X, v, parents)
        for p, b in zip(parents, coef):
            weights[(columns[p], columns[v])] = (float(b), float(b * sd[p] / sd[v]))
    fitted = []
    for e in edges:
        w, sw = weights[(e["source"], e["target"])]
        fitted.append({"source": e["source"], "target": e["target"], "weight": w, "std_weight": sw})
    return {"nodes": columns, "edges": fitted, "bic": _bic(X, pm)}


def train_model(enc: Encoded, causal_graph: dict) -> dict:
    """tool_2 train: orient undirected CPDAG edges by BIC (never creating a cycle), then fit."""
    directed = [{"source": e["source"], "target": e["target"]} for e in causal_graph["edges"] if e["directed"]]
    undirected = [e for e in causal_graph["edges"] if not e["directed"]]
    X = enc.matrix
    for e in undirected:
        a, b = e["source"], e["target"]
        options = []
        for s, t in ((a, b), (b, a)):
            if _reaches(directed, t, s):
                continue  # would close a cycle
            cand = directed + [{"source": s, "target": t}]
            options.append((_bic(X, _parent_map(enc.columns, cand)), s, t))
        _, s, t = min(options)
        directed.append({"source": s, "target": t})
    return fit_model(enc, directed)


def score_model(enc: Encoded, previous_edges: list[dict], new_edges: list[dict]) -> dict:
    """tool_3 evaluate: BIC change of an edited model relative to the previous version."""
    old = fit_model(enc, previous_edges)
    new = fit_model(enc, new_edges)
    return {"model": new, "bic_change": new["bic"] - old["bic"]}


# ---------------------------------------------------------------- tool_4 extract: causal paths


def all_paths(edges: list[dict], source: str, target: str, limit: int = 100) -> list[list[str]]:
    out: dict[str, list[str]] = {}
    for e in edges:
        out.setdefault(e["source"], []).append(e["target"])
    paths: list[list[str]] = []

    def dfs(node: str, path: list[str]) -> None:
        if len(paths) >= limit:
            return
        if node == target:
            paths.append(path)
            return
        for nxt in out.get(node, []):
            if nxt not in path:
                dfs(nxt, path + [nxt])

    dfs(source, [source])
    return sorted(paths, key=len)


# ---------------------------------------------------------------- tool_5 execute: debias dataset


def debias_dataset(df: pd.DataFrame, types: dict[str, str], refined: dict, debiased: dict, seed: int = 0) -> pd.DataFrame:
    """Regenerate data along the debiased causal model.

    Each edge of the refined model has a fitted weight b. In the debiased model the same edge carries
    a multiplier m in [0, 1] (0 = removed). Nodes are visited in topological order and shifted by
        new_v = old_v + sum_p ( m_p * b_p * new_p  -  b_p * old_p )
    which keeps every row's residual (its individual information) and only removes the
    weakened causal influence and its downstream effects.
    """
    enc = encode(df, types, refined["nodes"])
    cols = enc.columns
    X = enc.matrix
    new = X.copy()
    rng = np.random.default_rng(seed)
    idx = {c: i for i, c in enumerate(cols)}
    mult = {(e["source"], e["target"]): float(e.get("multiplier", 1.0)) for e in debiased["edges"]}
    incoming: dict[str, list[dict]] = {}
    for e in refined["edges"]:
        incoming.setdefault(e["target"], []).append(e)
    for v in topological_order(cols, refined["edges"]):
        vi = idx[v]
        delta = np.zeros(len(X))
        for e in incoming.get(v, []):
            pi = idx[e["source"]]
            m = mult.get((e["source"], v), 0.0)  # missing in debiased model = removed
            delta += m * e["weight"] * new[:, pi] - e["weight"] * X[:, pi]
        value = X[:, vi] + delta
        if types[v] == "categorical":
            # Stochastic rounding to a category code: a shift of 0.3 moves 30% of rows one level,
            # so the expected code matches the linear model (nearest-code rounding would hide small shifts).
            lo = np.floor(value)
            value = lo + (rng.random(len(value)) < (value - lo))
            value = np.clip(value, 0, len(enc.categories[v]) - 1)
        new[:, vi] = value
    out = df.copy()
    for c in cols:
        if types[c] == "categorical":
            levels = enc.categories[c]
            out[c] = [levels[int(k)] for k in new[:, idx[c]]]
        else:
            decimals = _decimals(df[c])
            out[c] = np.round(new[:, idx[c]], decimals)
    return out


def _decimals(s: pd.Series) -> int:
    for d in range(4):
        if np.allclose(s, s.round(d)):
            return d
    return 4
