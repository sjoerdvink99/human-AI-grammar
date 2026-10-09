"""Application state for one user session, named after the design's representations."""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from typing import Any

import numpy as np
import pandas as pd

from .graph import CausalModel


@dataclass
class EncodedData:
    """Numeric view of a tabular dataset: nominal columns become integer codes."""

    raw: pd.DataFrame
    nominal: list[str]
    categories: dict[str, list[Any]]
    enc: pd.DataFrame  # float matrix, same columns as raw
    integer_cols: set[str]

    @classmethod
    def build(cls, raw: pd.DataFrame, nominal: list[str]) -> "EncodedData":
        enc = pd.DataFrame(index=raw.index)
        cats: dict[str, list[Any]] = {}
        integer_cols: set[str] = set()
        for c in raw.columns:
            if c in nominal:
                values = sorted(raw[c].dropna().unique().tolist(), key=lambda v: (str(type(v)), v))
                cats[c] = values
                lookup = {v: i for i, v in enumerate(values)}
                enc[c] = raw[c].map(lookup).astype(float)
            else:
                col = pd.to_numeric(raw[c], errors="coerce").astype(float)
                enc[c] = col
                if np.all(np.isclose(col.dropna() % 1, 0)):
                    integer_cols.add(c)
        return cls(raw=raw, nominal=list(nominal), categories=cats, enc=enc, integer_cols=integer_cols)

    def decode(self, enc: pd.DataFrame) -> pd.DataFrame:
        out = pd.DataFrame(index=enc.index)
        for c in enc.columns:
            if c in self.categories:
                cats = self.categories[c]
                codes = np.clip(np.rint(enc[c].to_numpy()), 0, len(cats) - 1).astype(int)
                out[c] = [cats[i] for i in codes]
            elif c in self.integer_cols:
                out[c] = np.rint(enc[c].to_numpy()).astype(int)
            else:
                out[c] = enc[c].round(4)
        return out


@dataclass
class Session:
    id: str
    dataset_name: str
    dataset: pd.DataFrame  # dataset_1 (raw, NA rows dropped)
    causal_settings: dict | None = None  # causal_settings_1
    data: EncodedData | None = None
    causal_graph: CausalModel | None = None  # causal_graph_1 (from tool_1)
    causal_model_versions: list[CausalModel] = field(default_factory=list)  # causal_model_1, _2, ...
    bic_history: list[float] = field(default_factory=list)  # BIC of each causal_model version (tool_3)
    refined_causal_model: CausalModel | None = None  # refined_causal_model_1
    debiased_versions: list[CausalModel] = field(default_factory=list)  # debiased_causal_model_*
    debiased_enc: pd.DataFrame | None = None  # debiased_dataset_1 (encoded)
    evaluation_settings: dict | None = None  # evaluation_settings_1
    original_metrics: dict | None = None  # original_metrics_1
    rounds: list[dict] = field(default_factory=list)  # earlier debias rounds' metrics

    @property
    def causal_model(self) -> CausalModel | None:
        return self.causal_model_versions[-1] if self.causal_model_versions else None

    @property
    def debiased_causal_model(self) -> CausalModel | None:
        return self.debiased_versions[-1] if self.debiased_versions else None


SESSIONS: dict[str, Session] = {}


def new_session(name: str, df: pd.DataFrame) -> Session:
    df = df.dropna().reset_index(drop=True)
    s = Session(id=uuid.uuid4().hex[:12], dataset_name=name, dataset=df)
    SESSIONS[s.id] = s
    return s
