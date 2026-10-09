"""tool_6 evaluate: fairness and accuracy metrics.

evaluate (P5): r1 + r11 -> r12
compare  (P6): r1 + r15 + r11 + r16 -> r17
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import GaussianNB
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

CLASSIFIERS = {
    "logistic": ("Logistic regression", lambda: LogisticRegression(max_iter=1000)),
    "tree": ("Decision tree", lambda: DecisionTreeClassifier(max_depth=6, random_state=0)),
    "naive_bayes": ("Naive Bayes", lambda: GaussianNB()),
    "knn": ("k-nearest neighbours", lambda: KNeighborsClassifier(n_neighbors=15)),
}

METRICS = [
    # key, label, ideal value, description
    ("accuracy", "Accuracy", 1.0, "share of correct predictions on held-out rows (true labels)"),
    ("f1", "F1 score", 1.0, "harmonic mean of precision and recall for the positive outcome"),
    ("label_parity_diff", "Label parity difference", 0.0,
     "P(positive label | unprivileged) − P(positive label | privileged) in the data itself"),
    ("statistical_parity_diff", "Statistical parity difference", 0.0,
     "P(predicted positive | unprivileged) − P(predicted positive | privileged)"),
    ("disparate_impact", "Disparate impact", 1.0,
     "P(predicted positive | unprivileged) ÷ P(predicted positive | privileged)"),
    ("equal_opportunity_diff", "Equal opportunity difference", 0.0,
     "true-positive rate (unprivileged) − true-positive rate (privileged)"),
]


def validate_spec(df: pd.DataFrame, spec: dict) -> None:
    """r11 must name existing columns and values present in them."""
    for k in ("target", "positive", "sensitive", "privileged"):
        if not spec.get(k) and spec.get(k) != 0:
            raise ValueError(f"Fairness spec is missing '{k}'.")
    if spec["target"] == spec["sensitive"]:
        raise ValueError("Target and sensitive attribute must differ.")
    for col, val in ((spec["target"], spec["positive"]), (spec["sensitive"], spec["privileged"])):
        if col not in df.columns:
            raise ValueError(f"Unknown column '{col}'.")
        if str(val) not in set(df[col].astype(str)):
            raise ValueError(f"Value '{val}' does not occur in column '{col}'.")


def _features(df: pd.DataFrame, target: str) -> pd.DataFrame:
    X = df.drop(columns=[target])
    cat = [c for c in X.columns if not pd.api.types.is_numeric_dtype(X[c])]
    return pd.get_dummies(X, columns=cat, drop_first=True).astype(float)


def _metrics(y_true, y_pred, label, priv) -> dict:
    y_true, y_pred, label, priv = map(np.asarray, (y_true, y_pred, label, priv))
    unp = ~priv

    def rate(a, m):
        return float(a[m].mean()) if m.any() else 0.0

    tp = ((y_pred == 1) & (y_true == 1)).sum()
    prec = tp / max((y_pred == 1).sum(), 1)
    rec = tp / max((y_true == 1).sum(), 1)
    p_u, p_p = rate(y_pred, unp), rate(y_pred, priv)
    return {
        "accuracy": float((y_true == y_pred).mean()),
        "f1": float(2 * prec * rec / max(prec + rec, 1e-9)),
        "label_parity_diff": rate(label, unp) - rate(label, priv),
        "statistical_parity_diff": p_u - p_p,
        "disparate_impact": p_u / p_p if p_p > 0 else 0.0,
        "equal_opportunity_diff": rate(y_pred, unp & (y_true == 1)) - rate(y_pred, priv & (y_true == 1)),
    }


def _run(train_df, test_df, y_true_test, spec, classifier) -> dict:
    tgt = spec["target"]
    pos = str(spec["positive"])
    X_all = _features(pd.concat([train_df, test_df]), tgt)
    X_tr, X_te = X_all.iloc[: len(train_df)], X_all.iloc[len(train_df):]
    y_tr = (train_df[tgt].astype(str) == pos).astype(int).to_numpy()
    if len(set(y_tr)) < 2:
        raise ValueError("The training labels contain only one class.")
    model = make_pipeline(StandardScaler(), CLASSIFIERS[classifier][1]())
    model.fit(X_tr, y_tr)
    y_pred = model.predict(X_te)
    priv = (test_df[spec["sensitive"]].astype(str) == str(spec["privileged"])).to_numpy()
    label = (test_df[tgt].astype(str) == pos).astype(int).to_numpy()
    out = _metrics(y_true_test, y_pred, label, priv)
    return {k: round(v, 4) for k, v in out.items()}


def _split(df: pd.DataFrame):
    return train_test_split(np.arange(len(df)), test_size=0.3, random_state=0)


def evaluate(df: pd.DataFrame, spec: dict, classifier: str = "logistic") -> dict:
    """r12: metrics of a classifier trained on the original data."""
    validate_spec(df, spec)
    tr, te = _split(df)
    y_true = (df[spec["target"]].astype(str).iloc[te] == str(spec["positive"])).astype(int).to_numpy()
    values = _run(df.iloc[tr], df.iloc[te], y_true, spec, classifier)
    return {"classifier": classifier, "metrics": _meta(), "original": values}


def compare(df: pd.DataFrame, debiased: pd.DataFrame, spec: dict, classifier: str) -> dict:
    """r17: original vs debiased, same split and classifier. Accuracy uses the true labels."""
    if classifier not in CLASSIFIERS:
        raise ValueError(f"Unknown classifier '{classifier}'.")
    validate_spec(df, spec)
    tr, te = _split(df)
    y_true = (df[spec["target"]].astype(str).iloc[te] == str(spec["positive"])).astype(int).to_numpy()
    orig = _run(df.iloc[tr], df.iloc[te], y_true, spec, classifier)
    deb = _run(debiased.iloc[tr], debiased.iloc[te], y_true, spec, classifier)
    return {"classifier": classifier, "metrics": _meta(), "original": orig, "debiased": deb}


def _meta() -> list[dict]:
    return [{"key": k, "label": l, "ideal": i, "description": d} for k, l, i, d in METRICS]
