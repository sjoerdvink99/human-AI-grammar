"""tool_6 evaluate: fairness, utility and (for debiased data) distortion metrics.

evaluation_settings = {
  mode: "attribute" | "subgroups",
  sensitive: str, privileged: list[value] | {"op": ">=", "value": x}   (mode attribute)
  group_a: [cond], group_b: [cond]  with cond = {attr, op, value}       (mode subgroups)
  classifier: "logistic_regression" | "random_forest" | "decision_tree" | "naive_bayes",
  favorable: value of the label that counts as the positive outcome
}
Group A is the privileged / reference group, group B the comparison group.
Differences are reported as B - A (0 = parity, negative = B disadvantaged).
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import GaussianNB
from sklearn.neighbors import NearestNeighbors
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.tree import DecisionTreeClassifier

CLASSIFIERS = {
    "logistic_regression": ("Logistic regression", lambda: LogisticRegression(max_iter=2000)),
    "random_forest": ("Random forest", lambda: RandomForestClassifier(n_estimators=150, max_depth=8, random_state=0)),
    "decision_tree": ("Decision tree", lambda: DecisionTreeClassifier(max_depth=6, random_state=0)),
    "naive_bayes": ("Gaussian naive Bayes", lambda: GaussianNB()),
}

SEED = 42


def _match(df: pd.DataFrame, cond: dict) -> pd.Series:
    col, op, val = df[cond["attr"]], cond.get("op", "=="), cond["value"]
    if op in (">=", "<", ">", "<="):
        num = pd.to_numeric(col, errors="coerce")
        v = float(val)
        return {">=": num >= v, "<": num < v, ">": num > v, "<=": num <= v}[op]
    if op == "!=":
        return col.astype(str) != str(val)
    return col.astype(str) == str(val)


def group_masks(df: pd.DataFrame, settings: dict) -> tuple[pd.Series, pd.Series, str, str]:
    """Returns (mask_a, mask_b, name_a, name_b) on the ORIGINAL dataset."""
    if settings.get("mode", "attribute") == "attribute":
        attr = settings["sensitive"]
        priv = settings.get("privileged")
        if isinstance(priv, dict):  # numeric threshold
            a = _match(df, {"attr": attr, **priv})
            name_a = f"{attr} {priv['op']} {priv['value']}"
            name_b = f"not ({name_a})"
        else:
            vals = [str(v) for v in (priv if isinstance(priv, list) else [priv])]
            a = df[attr].astype(str).isin(vals)
            name_a = f"{attr} = {', '.join(vals)}"
            name_b = f"{attr} ≠ {', '.join(vals)}"
        return a, ~a, name_a, name_b
    a = pd.Series(True, index=df.index)
    for c in settings.get("group_a", []):
        a &= _match(df, c)
    b = pd.Series(True, index=df.index)
    for c in settings.get("group_b", []):
        b &= _match(df, c)
    fmt = lambda cs: " & ".join(f"{c['attr']} {c.get('op', '==')} {c['value']}" for c in cs) or "all"
    return a, b, fmt(settings.get("group_a", [])), fmt(settings.get("group_b", []))


def _rate(y: np.ndarray, mask: np.ndarray) -> float | None:
    return float(y[mask].mean()) if mask.sum() else None


def _diff(b, a):
    return None if a is None or b is None else round(b - a, 4)


def evaluate(
    data: pd.DataFrame,
    original: pd.DataFrame,
    label: str,
    nominal: list[str],
    settings: dict,
    ranges: dict[str, float] | None = None,
) -> dict:
    """Metrics of `data` (original or debiased). Group membership always comes from `original`."""
    mask_a, mask_b, name_a, name_b = group_masks(original, settings)
    mask_a, mask_b = mask_a.to_numpy(), mask_b.to_numpy()
    if mask_a.sum() == 0 or mask_b.sum() == 0:
        raise ValueError("one of the groups is empty — adjust the sensitive attribute or subgroup definitions")
    fav = str(settings.get("favorable"))
    y = (data[label].astype(str) == fav).astype(int).to_numpy()
    if y.min() == y.max():
        raise ValueError("label has a single class after encoding; choose another favorable value")

    # ---- dataset-based fairness -------------------------------------------
    ra, rb = _rate(y, mask_a), _rate(y, mask_b)
    dataset_metrics = {
        "positive_rate_a": round(ra, 4),
        "positive_rate_b": round(rb, 4),
        "statistical_parity_difference": _diff(rb, ra),
        "disparate_impact": round(rb / ra, 4) if ra else None,
    }

    # ---- classifier-based fairness and utility ----------------------------
    feats = [c for c in data.columns if c != label]
    cat = [c for c in feats if c in nominal]
    num = [c for c in feats if c not in nominal]
    X = data[feats].copy()
    for c in cat:
        X[c] = X[c].astype(str)
    pre = ColumnTransformer(
        [("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), cat), ("num", StandardScaler(), num)]
    )
    clf_key = settings.get("classifier", "logistic_regression")
    clf = Pipeline([("pre", pre), ("clf", CLASSIFIERS[clf_key][1]())])
    idx = np.arange(len(data))
    tr, te = train_test_split(idx, test_size=0.3, random_state=SEED, stratify=y)
    clf.fit(X.iloc[tr], y[tr])
    pred = clf.predict(X.iloc[te])
    yt, ta, tb = y[te], mask_a[te], mask_b[te]

    def tpr(m):
        pos = m & (yt == 1)
        return float(pred[pos].mean()) if pos.sum() else None

    def fpr(m):
        neg = m & (yt == 0)
        return float(pred[neg].mean()) if neg.sum() else None

    pa, pb = _rate(pred, ta), _rate(pred, tb)
    eod, fpd = _diff(tpr(tb), tpr(ta)), _diff(fpr(tb), fpr(ta))
    # individual fairness: consistency of predictions among 5 nearest neighbours (1 = fully consistent)
    Xt = pre.fit(X.iloc[tr]).transform(X.iloc[te])
    k = min(6, len(te))
    nn = NearestNeighbors(n_neighbors=k).fit(Xt)
    _, nbrs = nn.kneighbors(Xt)
    consistency = 1 - float(np.mean(np.abs(pred - pred[nbrs[:, 1:]].mean(axis=1))))

    classifier_metrics = {
        "accuracy": round(float(accuracy_score(yt, pred)), 4),
        "f1": round(float(f1_score(yt, pred, zero_division=0)), 4),
        "predicted_positive_rate_a": None if pa is None else round(pa, 4),
        "predicted_positive_rate_b": None if pb is None else round(pb, 4),
        "statistical_parity_difference": _diff(pb, pa),
        "equal_opportunity_difference": eod,
        "false_positive_rate_difference": fpd,
        "average_odds_difference": None if eod is None or fpd is None else round((eod + fpd) / 2, 4),
        "individual_fairness": round(consistency, 4),
    }

    result = {
        "groups": {"a": name_a, "b": name_b, "size_a": int(mask_a.sum()), "size_b": int(mask_b.sum())},
        "classifier": CLASSIFIERS[clf_key][0],
        "favorable": fav,
        "dataset": dataset_metrics,
        "model": classifier_metrics,
    }
    if data is not original:
        result["distortion"] = distortion(original, data, nominal, ranges)
    return result


def distortion(original: pd.DataFrame, new: pd.DataFrame, nominal: list[str], ranges: dict[str, float] | None) -> dict:
    """Mean normalized per-cell change between original and debiased rows."""
    per_col = {}
    cell = np.zeros(len(original))
    for c in original.columns:
        if c in nominal:
            d = (original[c].astype(str) != new[c].astype(str)).astype(float).to_numpy()
        else:
            o = pd.to_numeric(original[c]).to_numpy(dtype=float)
            nw = pd.to_numeric(new[c]).to_numpy(dtype=float)
            rng = (ranges or {}).get(c) or (np.ptp(o) or 1.0)
            d = np.abs(o - nw) / rng
        per_col[c] = round(float(d.mean()), 4)
        cell += d
    cell /= len(original.columns)
    return {
        "mean": round(float(cell.mean()), 4),
        "rows_changed": int((cell > 1e-9).sum()),
        "rows_total": int(len(original)),
        "per_attribute": per_col,
    }
