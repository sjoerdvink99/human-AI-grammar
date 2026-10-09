"""In-memory application state for the single-user session.

Holds `dataset` (dataset_1) and `debiased_dataset` (debiased_dataset_1).
Causal model versions live in the frontend and are sent with each request.
"""
from __future__ import annotations

import io
from dataclasses import dataclass, field

import numpy as np
import pandas as pd

MAX_CATEGORIES = 12


@dataclass
class Encoded:
    """Numeric view of a DataFrame: categorical columns become integer codes."""

    matrix: np.ndarray
    columns: list[str]
    types: dict[str, str]
    categories: dict[str, list[str]]


@dataclass
class Store:
    dataset: pd.DataFrame | None = None
    dataset_name: str = ""
    types: dict[str, str] = field(default_factory=dict)
    debiased_dataset: pd.DataFrame | None = None


STORE = Store()


def guess_types(df: pd.DataFrame) -> dict[str, str]:
    types = {}
    for c in df.columns:
        s = df[c]
        if s.dtype == object or str(s.dtype) in ("category", "bool"):
            types[c] = "categorical"
        elif s.nunique() <= 5:
            types[c] = "categorical"
        else:
            types[c] = "numeric"
    return types


def load_csv(text: str) -> pd.DataFrame:
    df = pd.read_csv(io.StringIO(text))
    df = df.dropna(axis=0, how="any").reset_index(drop=True)
    if len(df) < 20:
        raise ValueError("Dataset needs at least 20 complete rows.")
    if df.shape[1] < 2:
        raise ValueError("Dataset needs at least 2 columns.")
    return df


def normalize(df: pd.DataFrame, types: dict[str, str]) -> pd.DataFrame:
    """Cast columns to their declared type (categorical -> str, numeric -> float)."""
    out = df.copy()
    for c, t in types.items():
        if t == "categorical":
            if out[c].nunique() > MAX_CATEGORIES * 4:
                raise ValueError(f"Column '{c}' has too many distinct values to be categorical.")
            out[c] = out[c].astype(str)
        else:
            out[c] = pd.to_numeric(out[c], errors="raise").astype(float)
    return out


def encode(df: pd.DataFrame, types: dict[str, str], columns: list[str] | None = None) -> Encoded:
    columns = columns or list(df.columns)
    cats: dict[str, list[str]] = {}
    cols = []
    for c in columns:
        if types[c] == "categorical":
            levels = sorted(df[c].astype(str).unique().tolist())
            cats[c] = levels
            lookup = {v: i for i, v in enumerate(levels)}
            cols.append(df[c].astype(str).map(lookup).to_numpy(dtype=float))
        else:
            cols.append(df[c].to_numpy(dtype=float))
    return Encoded(np.column_stack(cols), columns, {c: types[c] for c in columns}, cats)


def sample_dataset(n: int = 1200, seed: int = 7) -> pd.DataFrame:
    """Synthetic hiring data with a gender bias routed through experience and directly into hiring."""
    rng = np.random.default_rng(seed)
    male = rng.random(n) < 0.5
    age = np.clip(rng.normal(36, 8, n), 21, 65).round()
    education = np.clip(rng.normal(14, 2, n), 10, 21).round()
    experience = np.clip(0.55 * (age - 22) + 2.0 * male + rng.normal(0, 2, n), 0, None).round(1)
    test_score = np.clip(40 + 2.2 * education + rng.normal(0, 7, n), 0, 100).round(1)
    department = rng.choice(["Engineering", "Sales", "Support"], n)
    logit = -7.5 + 0.22 * experience + 0.06 * test_score + 0.12 * education + 1.1 * male
    hired = rng.random(n) < 1 / (1 + np.exp(-logit))
    return pd.DataFrame(
        {
            "gender": np.where(male, "Male", "Female"),
            "age": age,
            "education_years": education,
            "experience": experience,
            "test_score": test_score,
            "department": department,
            "hired": np.where(hired, "Yes", "No"),
        }
    )
