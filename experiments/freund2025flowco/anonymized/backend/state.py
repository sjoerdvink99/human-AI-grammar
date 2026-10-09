"""Application state. Names follow the design identifiers (see PLAN.md)."""
from __future__ import annotations

import copy
import io
import os
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass, field

import pandas as pd

WORK_DIR = os.environ.get("WORK_DIR") or os.path.join(tempfile.gettempdir(), "systemx_runs")
os.makedirs(WORK_DIR, exist_ok=True)


@dataclass
class Project:
    # r1: artifact tabular
    dataset: pd.DataFrame | None = None
    dataset_name: str = ""
    dataset_path: str = ""
    # r2 (graph) + per-node r3 spec, r4 stub, r5 code. Every change is a new snapshot (version).
    versions: list[dict] = field(default_factory=list)
    # r6 + r7*: latest pipeline run (also kept per run in run_history)
    run_result: dict | None = None
    run_history: list[dict] = field(default_factory=list)
    # P3 debug rounds, P4 asks, P7 tests, P8 probes, P9 chart checks
    debug_log: list[dict] = field(default_factory=list)
    asks: list[dict] = field(default_factory=list)
    tests: list[dict] = field(default_factory=list)
    test_rounds: list[dict] = field(default_factory=list)
    probes: list[dict] = field(default_factory=list)
    probe_rounds: list[dict] = field(default_factory=list)
    chart_checks: list[dict] = field(default_factory=list)

    @property
    def graph(self) -> dict:
        return self.versions[-1]["graph"] if self.versions else {"nodes": [], "edges": []}

    def commit(self, graph: dict, cause: str) -> dict:
        snap = {
            "version": len(self.versions) + 1,
            "cause": cause,
            "time": time.time(),
            "graph": copy.deepcopy(graph),
        }
        self.versions.append(snap)
        return snap

    def set_dataset(self, name: str, raw: bytes) -> None:
        df = pd.read_csv(io.BytesIO(raw))
        self.dataset = df
        self.dataset_name = name
        self.dataset_path = os.path.join(WORK_DIR, f"dataset_{uuid.uuid4().hex[:8]}.pkl")
        df.to_pickle(self.dataset_path)

    def dataset_summary(self, rows: int = 5) -> str:
        df = self.dataset
        if df is None:
            return "(no dataset)"
        lines = [f"Dataset '{self.dataset_name}' with {df.shape[0]} rows and {df.shape[1]} columns.", "Columns:"]
        for c in df.columns:
            s = df[c]
            ex = ", ".join(map(str, s.dropna().unique()[:4]))
            lines.append(f"  - {c!s} ({s.dtype}, {s.isna().sum()} missing) e.g. {ex}")
        lines.append("First rows (CSV):")
        lines.append(df.head(rows).to_csv(index=False))
        return "\n".join(lines)

    def dataset_preview(self) -> dict | None:
        df = self.dataset
        if df is None:
            return None
        head = df.head(50)
        return {
            "name": self.dataset_name,
            "shape": list(df.shape),
            "columns": [str(c) for c in df.columns],
            "dtypes": [str(t) for t in df.dtypes],
            "rows": head.astype(object).where(head.notna(), None).values.tolist(),
        }


PROJECT = Project()
LOCK = threading.Lock()  # one operation at a time
