"""Graph tools.

tool_1 extract  : extract_cpdag   (r1 + r2 -> r3)   PC algorithm with Fisher-z tests
tool_2 train    : train_sem       (r1 + r3 -> r4)   orient remaining edges, fit linear SEM weights
tool_3 evaluate : bic_score       (r1 + r4 -> r5)   BIC of the linear-Gaussian SEM
tool_4 extract  : extract_paths   (r6 + r9 -> r10*) directed causal paths through the selected node
tool_5 execute  : simulate        (r1 + r14 -> r15) regenerate the dataset from the edited SEM

Graph format (shared by r3, r4, r6, r10, r14):
  {"nodes": [{"id", "type", "role"}],
   "edges": [{"source", "target", "directed", "weight", "scale"}]}
"""
from __future__ import annotations

import itertools
import math

import numpy as np
import pandas as pd
from scipy import stats

from .store import describe


# ---------------------------------------------------------------- encoding

def encode(df: pd.DataFrame, columns: list[str]) -> tuple[np.ndarray, dict]:
    """Integer-code categorical columns; return float matrix and per-column info."""
    info = {c["name"]: c for c in describe(df[columns])}
    mats = []
    for c in columns:
        s = df[c]
        if info[c]["type"] == "categorical":
            cats = sorted(s.astype(str).unique().tolist())
            info[c]["codes"] = cats
            mats.append(s.astype(str).map({v: i for i, v in enumerate(cats)}).to_numpy(float))
        else:
            mats.append(s.to_numpy(float))
    return np.column_stack(mats), info


def _roles(columns, spec) -> dict[str, str]:
    sens = set(spec.get("sensitive") or [])
    tgt = spec.get("target")
    return {c: "target" if c == tgt else "sensitive" if c in sens else "feature" for c in columns}


# ---------------------------------------------------------------- tool_1 extract

def _fisher_z(corr: np.ndarray, i: int, j: int, cond: tuple, n: int) -> float:
    idx = [i, j, *cond]
    sub = corr[np.ix_(idx, idx)]
    try:
        prec = np.linalg.pinv(sub)
    except np.linalg.LinAlgError:
        return 1.0
    r = -prec[0, 1] / math.sqrt(abs(prec[0, 0] * prec[1, 1]) + 1e-12)
    r = max(min(r, 0.999999), -0.999999)
    z = 0.5 * math.log((1 + r) / (1 - r)) * math.sqrt(max(n - len(cond) - 3, 1))
    return 2 * (1 - stats.norm.cdf(abs(z)))


def extract_cpdag(df: pd.DataFrame, spec: dict) -> dict:
    """PC algorithm. spec = r2: {columns, target, sensitive, alpha, max_cond}."""
    columns = spec["columns"]
    alpha = float(spec.get("alpha", 0.05))
    max_cond = int(spec.get("max_cond", 3))
    X, info = encode(df, columns)
    n, p = X.shape
    std = X.std(axis=0)
    std[std == 0] = 1
    corr = np.corrcoef((X - X.mean(axis=0)) / std, rowvar=False)
    adj = {i: set(range(p)) - {i} for i in range(p)}
    sepset: dict[frozenset, tuple] = {}

    for level in range(max_cond + 1):
        changed = False
        for i in range(p):
            for j in sorted(adj[i]):
                nbrs = adj[i] - {j}
                if len(nbrs) < level or j not in adj[i]:
                    continue
                for cond in itertools.combinations(sorted(nbrs), level):
                    if _fisher_z(corr, i, j, cond, n) > alpha:
                        adj[i].discard(j)
                        adj[j].discard(i)
                        sepset[frozenset((i, j))] = cond
                        changed = True
                        break
        if not changed and all(len(a) <= level for a in adj.values()):
            break

    # orientation state: directed[(a, b)] means a -> b
    roles = _roles(columns, spec)
    tier = {c: 0 if r == "sensitive" else 2 if r == "target" else 1 for c, r in roles.items()}
    und = {frozenset((i, j)) for i in range(p) for j in adj[i]}
    directed: set[tuple[int, int]] = set()

    def orient(a, b):
        e = frozenset((a, b))
        if e in und and (b, a) not in directed:
            und.discard(e)
            directed.add((a, b))
            return True
        return False

    # background knowledge from r2: sensitive attributes have no parents, target no children
    for e in list(und):
        a, b = tuple(e)
        ta, tb = tier[columns[a]], tier[columns[b]]
        if ta != tb and (ta == 0 or tb == 0 or ta == 2 or tb == 2):
            orient(a, b) if ta < tb else orient(b, a)

    # v-structures
    for k in range(p):
        for i, j in itertools.combinations(sorted(adj[k]), 2):
            if j in adj[i]:
                continue
            if k not in sepset.get(frozenset((i, j)), ()):
                for a in (i, j):
                    if tier[columns[k]] >= tier[columns[a]]:
                        orient(a, k)

    # Meek rules 1 and 2
    changed = True
    while changed:
        changed = False
        for e in list(und):
            b, c = tuple(e)
            for x, y in ((b, c), (c, b)):
                # R1: a -> x - y, a not adjacent y  =>  x -> y
                if any((a, x) in directed and y not in adj[a] and a != y for a in range(p)):
                    changed |= orient(x, y)
                    break
                # R2: x -> z -> y and x - y  =>  x -> y
                if any((x, z) in directed and (z, y) in directed for z in range(p)):
                    changed |= orient(x, y)
                    break

    nodes = [{"id": c, "type": info[c]["type"], "role": roles[c]} for c in columns]
    edges = [
        {"source": columns[a], "target": columns[b], "directed": True} for a, b in sorted(directed)
    ] + [
        {"source": columns[min(e)], "target": columns[max(e)], "directed": False}
        for e in sorted(und, key=lambda s: sorted(s))
    ]
    return {"nodes": nodes, "edges": edges}


# ---------------------------------------------------------------- helpers

def _has_path(edges: list[tuple[str, str]], start: str, goal: str) -> bool:
    out: dict[str, list[str]] = {}
    for a, b in edges:
        out.setdefault(a, []).append(b)
    stack, seen = [start], set()
    while stack:
        v = stack.pop()
        if v == goal:
            return True
        if v in seen:
            continue
        seen.add(v)
        stack.extend(out.get(v, []))
    return False


def topo_order(graph: dict) -> list[str]:
    ids = [n["id"] for n in graph["nodes"]]
    indeg = {i: 0 for i in ids}
    out: dict[str, list[str]] = {i: [] for i in ids}
    for e in graph["edges"]:
        out[e["source"]].append(e["target"])
        indeg[e["target"]] += 1
    queue = [i for i in ids if indeg[i] == 0]
    order = []
    while queue:
        v = queue.pop(0)
        order.append(v)
        for w in out[v]:
            indeg[w] -= 1
            if indeg[w] == 0:
                queue.append(w)
    if len(order) != len(ids):
        raise ValueError("The graph contains a cycle; remove or reverse an edge.")
    return order


def parents(graph: dict, node: str) -> list[str]:
    return [e["source"] for e in graph["edges"] if e["target"] == node]


def _ols(y: np.ndarray, Xp: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    A = np.column_stack([np.ones(len(y)), Xp]) if Xp.size else np.ones((len(y), 1))
    beta, *_ = np.linalg.lstsq(A, y, rcond=None)
    return beta, y - A @ beta


# ---------------------------------------------------------------- tool_2 train

def train_sem(df: pd.DataFrame, cpdag: dict) -> dict:
    """Orient remaining undirected edges acyclically, then fit standardized SEM weights."""
    cols = [n["id"] for n in cpdag["nodes"]]
    tier = {n["id"]: {"sensitive": 0, "feature": 1, "target": 2}[n["role"]] for n in cpdag["nodes"]}
    rank = {c: (tier[c], i) for i, c in enumerate(cols)}
    directed = [(e["source"], e["target"]) for e in cpdag["edges"] if e["directed"]]
    for e in cpdag["edges"]:
        if e["directed"]:
            continue
        a, b = sorted((e["source"], e["target"]), key=lambda c: rank[c])
        if _has_path(directed, b, a):
            a, b = b, a
        directed.append((a, b))
    graph = {
        "nodes": [dict(n) for n in cpdag["nodes"]],
        "edges": [{"source": a, "target": b, "directed": True} for a, b in directed],
    }
    return fit_weights(df, graph)


def fit_weights(df: pd.DataFrame, graph: dict) -> dict:
    """Standardized OLS coefficient for every edge (parents -> child)."""
    topo_order(graph)
    cols = [n["id"] for n in graph["nodes"]]
    X, _ = encode(df, cols)
    sd = X.std(axis=0)
    sd[sd == 0] = 1
    Z = (X - X.mean(axis=0)) / sd
    idx = {c: i for i, c in enumerate(cols)}
    new_edges = []
    for child in cols:
        ps = parents(graph, child)
        if not ps:
            continue
        beta, _ = _ols(Z[:, idx[child]], Z[:, [idx[p] for p in ps]])
        for p, b in zip(ps, beta[1:]):
            old = next(e for e in graph["edges"] if e["source"] == p and e["target"] == child)
            new_edges.append({**old, "directed": True, "weight": round(float(b), 4)})
    return {"nodes": graph["nodes"], "edges": new_edges}


# ---------------------------------------------------------------- tool_3 evaluate

def bic_score(df: pd.DataFrame, graph: dict) -> float:
    """BIC of a linear-Gaussian SEM on standardized data (lower is better)."""
    cols = [n["id"] for n in graph["nodes"]]
    topo_order(graph)
    X, _ = encode(df, cols)
    sd = X.std(axis=0)
    sd[sd == 0] = 1
    Z = (X - X.mean(axis=0)) / sd
    n = Z.shape[0]
    idx = {c: i for i, c in enumerate(cols)}
    total = 0.0
    for c in cols:
        ps = parents(graph, c)
        _, resid = _ols(Z[:, idx[c]], Z[:, [idx[p] for p in ps]] if ps else np.empty((n, 0)))
        rss = max(float(resid @ resid), 1e-9)
        total += n * math.log(rss / n) + (len(ps) + 2) * math.log(n)
    return round(total, 2)


# ---------------------------------------------------------------- tool_4 extract

def extract_paths(graph: dict, node: str, target: str | None, limit: int = 24) -> list[dict]:
    """All directed simple paths through `node`: from it to the target and from roots into it."""
    out: dict[str, list[str]] = {}
    inn: dict[str, list[str]] = {}
    for e in graph["edges"]:
        out.setdefault(e["source"], []).append(e["target"])
        inn.setdefault(e["target"], []).append(e["source"])

    def walk(start, nbrs, stop):
        res, stack = [], [[start]]
        while stack and len(res) < 200:
            path = stack.pop()
            nxt = [w for w in nbrs.get(path[-1], []) if w not in path]
            if (stop(path[-1]) or not nxt) and len(path) > 1:
                res.append(path)
                if stop(path[-1]):
                    continue
            for w in nxt:
                stack.append(path + [w])
        return res

    downstream = walk(node, out, lambda v: v == target) if node != target else [[node]]
    upstream = [list(reversed(p)) for p in walk(node, inn, lambda v: not inn.get(v))]
    if not upstream:
        upstream = [[node]]
    paths = []
    for up in upstream:
        for down in downstream:
            full = up + down[1:]
            if len(full) > 1 and full not in paths:
                paths.append(full)
    paths.sort(key=lambda p: (target not in p, len(p)))
    role = {n["id"]: n for n in graph["nodes"]}
    weight = {(e["source"], e["target"]): e.get("weight") for e in graph["edges"]}
    result = []
    for p in paths[:limit]:
        result.append(
            {
                "nodes": [role[v] for v in p],
                "edges": [
                    {"source": a, "target": b, "directed": True, "weight": weight.get((a, b))}
                    for a, b in zip(p, p[1:])
                ],
                "path": p,
                "effect": round(float(np.prod([weight.get((a, b)) or 0 for a, b in zip(p, p[1:])])), 4),
            }
        )
    return result


# ---------------------------------------------------------------- tool_5 execute

def simulate(df: pd.DataFrame, graph: dict) -> pd.DataFrame:
    """Regenerate data from the SEM in r14.

    Each child keeps its own residual; the contribution of a parent through an edge with
    scale s becomes  b * (s * x_parent_new + (1 - s) * mean(x_parent)),  so a removed edge
    (s = 0) cuts the dependency without shifting the child's mean. Categorical columns are
    mapped back to their categories by stochastic rounding of the shifted code.
    """
    cols = [n["id"] for n in graph["nodes"]]
    order = topo_order(graph)
    X, info = encode(df, cols)
    idx = {c: i for i, c in enumerate(cols)}
    new = X.copy()
    for child in order:
        es = [e for e in graph["edges"] if e["target"] == child]
        if not es:
            continue
        ps = [e["source"] for e in es]
        beta, resid = _ols(X[:, idx[child]], X[:, [idx[p] for p in ps]])
        if all(float(e.get("scale", 1)) == 1 for e in es) and all(
            np.allclose(new[:, idx[p]], X[:, idx[p]]) for p in ps
        ):
            continue
        val = beta[0] + resid
        for b, e in zip(beta[1:], es):
            s = float(e.get("scale", 1))
            xp = new[:, idx[e["source"]]]
            val = val + b * (s * xp + (1 - s) * X[:, idx[e["source"]]].mean())
        new[:, idx[child]] = val

    out = df.copy()
    rng = np.random.default_rng(0)
    for c in cols:
        if np.allclose(new[:, idx[c]], X[:, idx[c]]):
            continue
        if info[c]["type"] == "categorical":
            # stochastic rounding of the shifted code (a linear-probability update):
            # a row whose value moved by +0.3 toward the next code flips with probability 0.3
            cats = info[c]["codes"]
            v = new[:, idx[c]]
            base = np.floor(v)
            mapped = base + (rng.random(len(v)) < (v - base))
            mapped = np.clip(mapped, 0, len(cats) - 1).astype(int)
            out[c] = [cats[k] for k in mapped]
            if pd.api.types.is_numeric_dtype(df[c]):
                out[c] = out[c].astype(df[c].dtype)
        else:
            v = new[:, idx[c]]
            if pd.api.types.is_integer_dtype(df[c]):
                v = np.round(v).astype(int)
            else:
                v = np.round(v, 3)
            out[c] = v
    return out
