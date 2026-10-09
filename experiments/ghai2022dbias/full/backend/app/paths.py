"""tool_4 extract: every directed path between endpoints_1.source and endpoints_1.outcome."""
from __future__ import annotations

from .graph import CausalModel


def all_directed_paths(model: CausalModel, source: str, outcome: str, limit: int = 500) -> list[dict]:
    weights = {(e.source, e.target): e.weight for e in model.edges if e.directed}
    paths: list[list[str]] = []

    def dfs(node: str, path: list[str]) -> None:
        if len(paths) >= limit:
            return
        if node == outcome:
            paths.append(list(path))
            return
        for c in model.children(node):
            if c not in path:
                path.append(c)
                dfs(c, path)
                path.pop()

    if source != outcome:
        dfs(source, [source])
    out = []
    for p in paths:
        effect = 1.0
        for a, b in zip(p, p[1:]):
            effect *= weights.get((a, b)) or 0.0
        out.append({"nodes": p, "effect": round(effect, 4)})
    out.sort(key=lambda d: -abs(d["effect"]))
    return out
