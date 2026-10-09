"""tool_6 evaluate: train a classifier on a dataset and report accuracy and fairness metrics."""
from __future__ import annotations

import numpy as np
import pandas as pd

CLASSIFIERS = ("logistic_regression", "naive_bayes")


def _design_matrix(df: pd.DataFrame, types: dict[str, str], features: list[str]) -> np.ndarray:
    parts = []
    for c in features:
        if types[c] == "categorical":
            levels = sorted(df[c].astype(str).unique())
            for lv in levels[1:]:
                parts.append((df[c].astype(str) == lv).to_numpy(dtype=float))
        else:
            x = df[c].to_numpy(dtype=float)
            sd = x.std() or 1.0
            parts.append((x - x.mean()) / sd)
    if not parts:
        return np.zeros((len(df), 0))
    return np.column_stack(parts)


def _logistic_regression(X: np.ndarray, y: np.ndarray, Xt: np.ndarray, l2: float = 1e-2) -> np.ndarray:
    A = np.column_stack([X, np.ones(len(X))])
    w = np.zeros(A.shape[1])
    for _ in range(50):  # Newton-Raphson
        p = 1 / (1 + np.exp(-np.clip(A @ w, -30, 30)))
        grad = A.T @ (p - y) + l2 * w
        H = (A * (p * (1 - p))[:, None]).T @ A + l2 * np.eye(len(w))
        step = np.linalg.solve(H, grad)
        w -= step
        if np.abs(step).max() < 1e-6:
            break
    At = np.column_stack([Xt, np.ones(len(Xt))])
    return (1 / (1 + np.exp(-np.clip(At @ w, -30, 30)))) >= 0.5


def _naive_bayes(X: np.ndarray, y: np.ndarray, Xt: np.ndarray) -> np.ndarray:
    scores = []
    for cls in (0, 1):
        Xc = X[y == cls]
        if len(Xc) == 0:
            scores.append(np.full(len(Xt), -np.inf))
            continue
        mu, var = Xc.mean(axis=0), Xc.var(axis=0) + 1e-3
        ll = -0.5 * (((Xt - mu) ** 2) / var + np.log(2 * np.pi * var)).sum(axis=1)
        scores.append(ll + np.log(len(Xc) / len(X)))
    return scores[1] > scores[0]


def _rate(mask: np.ndarray, values: np.ndarray) -> float:
    return float(values[mask].mean()) if mask.any() else float("nan")


def distortion(original: pd.DataFrame, debiased: pd.DataFrame, types: dict[str, str]) -> float:
    """Mean per-cell change, numeric cells scaled by column range, categorical cells 0/1."""
    vals = []
    for c in original.columns:
        if types[c] == "categorical":
            vals.append((original[c].astype(str) != debiased[c].astype(str)).mean())
        else:
            rng = (original[c].max() - original[c].min()) or 1.0
            vals.append((np.abs(original[c] - debiased[c]) / rng).mean())
    return float(np.mean(vals))


def evaluate(
    df: pd.DataFrame,
    types: dict[str, str],
    settings: dict,
    label_df: pd.DataFrame | None = None,
    group_df: pd.DataFrame | None = None,
) -> dict:
    """Return original/debiased metrics as a record.

    settings: label, positive, sensitive, privileged, classifier, test_size, drop_sensitive, seed.
    label_df supplies the labels (defaults to df); group_df supplies group membership (defaults to df).
    """
    label, sensitive = settings["label"], settings["sensitive"]
    if label == sensitive:
        raise ValueError("Label and sensitive attribute must differ.")
    if types[label] != "categorical" or types[sensitive] != "categorical":
        raise ValueError("Label and sensitive attribute must be categorical columns.")
    clf = settings.get("classifier", "logistic_regression")
    if clf not in CLASSIFIERS:
        raise ValueError(f"Unknown classifier {clf}.")
    label_df = df if label_df is None else label_df
    group_df = df if group_df is None else group_df

    y = (label_df[label].astype(str) == str(settings["positive"])).to_numpy(dtype=float)
    priv = (group_df[sensitive].astype(str) == str(settings["privileged"])).to_numpy()
    features = [c for c in df.columns if c != label and not (settings.get("drop_sensitive", True) and c == sensitive)]
    X = _design_matrix(df, types, features)

    rng = np.random.default_rng(int(settings.get("seed", 0)))
    order = rng.permutation(len(df))
    n_test = max(10, int(len(df) * float(settings.get("test_size", 0.3))))
    test, train = order[:n_test], order[n_test:]
    if len(np.unique(y[train])) < 2:
        raise ValueError("The training split contains only one label value.")
    fit = _logistic_regression if clf == "logistic_regression" else _naive_bayes
    pred = fit(X[train], y[train], X[test]).astype(float)

    yt, gp = y[test], priv[test]
    tp = ((pred == 1) & (yt == 1)).sum()
    fp = ((pred == 1) & (yt == 0)).sum()
    fn = ((pred == 0) & (yt == 1)).sum()
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0

    sel_u, sel_p = _rate(~gp, pred), _rate(gp, pred)
    tpr_u, tpr_p = _rate(~gp & (yt == 1), pred), _rate(gp & (yt == 1), pred)
    fpr_u, fpr_p = _rate(~gp & (yt == 0), pred), _rate(gp & (yt == 0), pred)

    def clean(v: float) -> float | None:
        return None if v is None or np.isnan(v) else round(float(v), 4)

    return {
        "accuracy": clean((pred == yt).mean()),
        "f1": clean(f1),
        "statistical_parity_difference": clean(sel_u - sel_p),
        "disparate_impact": clean(sel_u / sel_p if sel_p else float("nan")),
        "equal_opportunity_difference": clean(tpr_u - tpr_p),
        "average_odds_difference": clean(0.5 * ((fpr_u - fpr_p) + (tpr_u - tpr_p))),
        "selection_rate_privileged": clean(sel_p),
        "selection_rate_unprivileged": clean(sel_u),
        "n_train": int(len(train)),
        "n_test": int(len(test)),
    }
