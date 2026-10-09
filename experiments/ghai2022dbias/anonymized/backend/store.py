"""In-memory table store for r1 (dataset) and r15 (debiased dataset)."""
from __future__ import annotations

import io
import uuid

import numpy as np
import pandas as pd

TABLES: dict[str, pd.DataFrame] = {}


def put(df: pd.DataFrame) -> str:
    tid = uuid.uuid4().hex[:12]
    TABLES[tid] = df
    return tid


def get(tid: str) -> pd.DataFrame:
    if tid not in TABLES:
        raise KeyError(f"unknown table {tid}")
    return TABLES[tid]


def read_csv(raw: bytes) -> pd.DataFrame:
    df = pd.read_csv(io.BytesIO(raw), sep=None, engine="python")
    df = df.dropna(axis=1, how="all").dropna(axis=0, how="any").reset_index(drop=True)
    if df.shape[1] < 2 or df.shape[0] < 20:
        raise ValueError("Need at least 2 columns and 20 complete rows.")
    return df


def sample_dataset(n: int = 1500, seed: int = 7) -> pd.DataFrame:
    """Synthetic loan-approval data with a gender effect on income and approval."""
    rng = np.random.default_rng(seed)
    gender = rng.choice(["Male", "Female"], size=n)
    male = (gender == "Male").astype(float)
    age = rng.integers(21, 66, size=n).astype(float)
    education = np.clip(np.round(rng.normal(14, 2.5, n)), 8, 22)
    income = 8 + 2.2 * education + 9 * male + 0.35 * age + rng.normal(0, 6, n)
    debt = np.clip(rng.normal(15, 6, n) + 0.1 * income, 0, None)
    credit = 450 + 2.5 * income - 3 * debt + 0.8 * age + rng.normal(0, 30, n)
    logit = -11 + 0.08 * income + 0.012 * credit - 0.05 * debt + 0.6 * male
    approved = np.where(rng.random(n) < 1 / (1 + np.exp(-logit)), "Yes", "No")
    return pd.DataFrame(
        {
            "gender": gender,
            "age": age.astype(int),
            "education_years": education.astype(int),
            "income_k": income.round(1),
            "debt_k": debt.round(1),
            "credit_score": credit.round(0).astype(int),
            "approved": approved,
        }
    )


def describe(df: pd.DataFrame) -> list[dict]:
    cols = []
    for c in df.columns:
        s = df[c]
        categorical = not pd.api.types.is_numeric_dtype(s) or s.nunique() <= 2
        cols.append(
            {
                "name": c,
                "type": "categorical" if categorical else "numeric",
                "unique": int(s.nunique()),
                "values": [str(v) for v in sorted(s.unique().tolist(), key=str)][:20]
                if s.nunique() <= 20
                else [],
            }
        )
    return cols


def preview(df: pd.DataFrame, rows: int = 50) -> dict:
    head = df.head(rows)
    return {
        "columns": list(df.columns),
        "rows": [[_cell(v) for v in r] for r in head.itertuples(index=False)],
        "n_rows": int(df.shape[0]),
    }


def _cell(v):
    if isinstance(v, (np.floating, float)):
        return round(float(v), 3)
    if isinstance(v, np.integer):
        return int(v)
    return str(v)
