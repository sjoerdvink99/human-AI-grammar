"""Graph representation shared by causal_graph, causal_model, refined_ and debiased_causal_model."""
from __future__ import annotations

import copy
from dataclasses import dataclass, field


@dataclass
class Edge:
    source: str
    target: str
    directed: bool = True
    weight: float | None = None  # standardized SEM coefficient (None until fitted / for undirected)


@dataclass
class CausalModel:
    nodes: list[str]
    edges: list[Edge] = field(default_factory=list)

    # ---- queries -------------------------------------------------------
    def find(self, a: str, b: str) -> Edge | None:
        """Edge between a and b in either direction."""
        for e in self.edges:
            if (e.source, e.target) in ((a, b), (b, a)):
                return e
        return None

    def parents(self, v: str) -> list[str]:
        return [e.source for e in self.edges if e.directed and e.target == v]

    def children(self, v: str) -> list[str]:
        return [e.target for e in self.edges if e.directed and e.source == v]

    def has_directed_path(self, a: str, b: str) -> bool:
        stack, seen = [a], set()
        while stack:
            u = stack.pop()
            if u == b:
                return True
            if u in seen:
                continue
            seen.add(u)
            stack.extend(self.children(u))
        return False

    def topological_order(self) -> list[str]:
        indeg = {v: len(self.parents(v)) for v in self.nodes}
        order, ready = [], [v for v in self.nodes if indeg[v] == 0]
        while ready:
            v = ready.pop(0)
            order.append(v)
            for c in self.children(v):
                indeg[c] -= 1
                if indeg[c] == 0:
                    ready.append(c)
        if len(order) != len(self.nodes):
            raise ValueError("graph has a directed cycle")
        return order

    def descendants(self, v: str) -> set[str]:
        out, stack = set(), list(self.children(v))
        while stack:
            u = stack.pop()
            if u not in out:
                out.add(u)
                stack.extend(self.children(u))
        return out

    def copy(self) -> "CausalModel":
        return copy.deepcopy(self)

    def to_json(self) -> dict:
        return {
            "nodes": list(self.nodes),
            "edges": [
                {"source": e.source, "target": e.target, "directed": e.directed, "weight": e.weight}
                for e in self.edges
            ],
        }


class GraphEditError(ValueError):
    pass


def would_create_cycle(m: CausalModel, source: str, target: str) -> bool:
    """Adding source -> target creates a cycle iff target already reaches source."""
    return m.has_directed_path(target, source)
