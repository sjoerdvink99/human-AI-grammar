"""tool_1: rule-based dataset summarizer implemented with pandas (process 1/3, [tool_1 extract])."""
from __future__ import annotations

import io
import math
from typing import Any

import pandas as pd


def _clean(v: Any) -> Any:
    if v is None:
        return None
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if hasattr(v, "item"):
        v = v.item()
    if isinstance(v, pd.Timestamp):
        return v.isoformat()
    return v


def _looks_temporal(s: pd.Series) -> bool:
    if not (s.dtype == object or pd.api.types.is_string_dtype(s)):
        return False
    sample = s.dropna().astype(str).head(50)
    if sample.empty or sample.str.fullmatch(r"-?\d+(\.\d+)?").all():
        return False
    parsed = pd.to_datetime(sample, errors="coerce", format="mixed")
    return parsed.notna().mean() > 0.9


def extract_summary(rows: list[dict], name: str = "dataset") -> dict:
    """data_summary_1: field types, statistics and sample values."""
    df = pd.DataFrame(rows)
    fields = []
    for col in df.columns:
        s = df[col]
        info: dict[str, Any] = {
            "name": str(col),
            "n_missing": int(s.isna().sum()),
            "n_unique": int(s.nunique(dropna=True)),
        }
        if pd.api.types.is_bool_dtype(s):
            info["dtype"] = "boolean"
        elif pd.api.types.is_numeric_dtype(s):
            info["dtype"] = "integer" if pd.api.types.is_integer_dtype(s) else "number"
            d = s.dropna()
            if not d.empty:
                info.update(min=_clean(d.min()), max=_clean(d.max()),
                            mean=_clean(round(float(d.mean()), 4)), std=_clean(round(float(d.std()), 4)) if len(d) > 1 else 0.0)
        elif _looks_temporal(s):
            info["dtype"] = "date"
            d = pd.to_datetime(s, errors="coerce", format="mixed").dropna()
            if not d.empty:
                info.update(min=d.min().isoformat(), max=d.max().isoformat())
        else:
            info["dtype"] = "string"
            top = s.dropna().astype(str).value_counts().head(5)
            info["top_values"] = [{"value": k, "count": int(v)} for k, v in top.items()]
        samples = s.dropna().drop_duplicates().head(5).tolist()
        info["samples"] = [_clean(x) for x in samples]
        fields.append(info)
    return {"name": name, "n_rows": int(len(df)), "n_fields": int(len(df.columns)), "fields": fields}


def parse_table(content: bytes, filename: str) -> list[dict]:
    """Parse an uploaded CSV/JSON file into dataset rows."""
    if filename.lower().endswith(".json"):
        df = pd.read_json(io.BytesIO(content))
    else:
        df = pd.read_csv(io.BytesIO(content))
    df = df.astype(object).where(pd.notna(df), None)
    return [{k: _clean(v) for k, v in r.items()} for r in df.to_dict(orient="records")]
