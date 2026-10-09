"""Model steps of the design, behind one swap point: ``run_model(actor, operation, **inputs)``.

- model_2 train    : attention_maps -> mixture   (Gaussian mixture over attention maps)
- model_2 evaluate : attention_maps + mixture -> scores
- model_1 train    : classifier + dataset + annotations + fine_tune_request -> classifier'

None of these steps is generative; they are learned numeric models, so the default
provider runs them locally. Swap ``PROVIDERS`` entries to change the implementation.
"""
from __future__ import annotations

import copy
from typing import Any, Callable

import numpy as np
import torch
import torch.nn.functional as F
from sklearn.mixture import GaussianMixture

from .classifier import GRID, AttnNet
from .data import Dataset

EPS = 1e-6


# ---------------------------------------------------------------- model_2 train
def model_2_train(attention: np.ndarray, n_components: int, seed: int = 0) -> dict:
    """Fit a diagonal Gaussian mixture to flattened attention maps -> mixture_1."""
    X = attention.reshape(len(attention), -1)
    k = max(1, min(n_components, len(X)))
    gmm = GaussianMixture(k, covariance_type="diag", reg_covar=1e-4, random_state=seed, n_init=3)
    gmm.fit(X)
    return {
        "weights": gmm.weights_.tolist(),
        "means": gmm.means_.reshape(k, GRID, GRID).tolist(),
        "variances": gmm.covariances_.reshape(k, GRID, GRID).tolist(),
        "_gmm": gmm,
    }


# ------------------------------------------------------------- model_2 evaluate
def model_2_evaluate(attention: np.ndarray, mixture: dict) -> list[dict]:
    """Score each attention map under the mixture -> scores_1 (one record per map)."""
    gmm: GaussianMixture = mixture["_gmm"]
    X = attention.reshape(len(attention), -1)
    resp = gmm.predict_proba(X)
    ll = gmm.score_samples(X)
    comp = resp.argmax(1)
    return [
        {"component": int(c), "responsibility": float(resp[i, c]), "log_likelihood": float(ll[i])}
        for i, c in enumerate(comp)
    ]


# ---------------------------------------------------------------- model_1 train
INTENSITY = {  # fine_tune_request_1 (categorical) -> training schedule
    "gentle": {"epochs": 1, "lambda_scale": 0.5},
    "standard": {"epochs": 2, "lambda_scale": 1.0},
    "strong": {"epochs": 4, "lambda_scale": 2.0},
}


def attention_loss(
    attn: torch.Tensor, neg_masks: torch.Tensor, pos_masks: torch.Tensor, lambda_neg: float, beta_pos: float
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """attn, neg_masks, pos_masks: [B, 8, 8]. Returns (loss, neg_mass, pos_mass) per image means.

    Penalises attention mass inside negative regions and rewards mass near positive points.
    """
    neg_mass = (attn * neg_masks).sum((1, 2))
    pos_mass = (attn * pos_masks).sum((1, 2))
    has_pos = (pos_masks.sum((1, 2)) > 0).float()
    loss = lambda_neg * neg_mass - beta_pos * has_pos * torch.log(pos_mass + EPS)
    return loss.mean(), neg_mass.mean(), pos_mass.mean()


def model_1_train(
    net: AttnNet,
    ds: Dataset,
    ann_idx: np.ndarray,
    neg_masks: np.ndarray,
    pos_masks: np.ndarray,
    request: str,
    lambda_neg: float,
    beta_pos: float,
    lr: float,
    seed: int = 0,
) -> AttnNet:
    """Fine-tune a copy of the classifier with cross-entropy + the attention loss."""
    sched = INTENSITY[request]
    torch.manual_seed(seed)
    net = copy.deepcopy(net)
    net.train()
    opt = torch.optim.Adam(net.parameters(), lr=lr)
    tr = ds.indices("train")
    x = torch.from_numpy(ds.images[tr])
    y = torch.from_numpy(ds.labels[tr])
    ax = torch.from_numpy(ds.images[ann_idx])
    nm = torch.from_numpy(neg_masks.astype(np.float32))
    pm = torch.from_numpy(pos_masks.astype(np.float32))
    lam = lambda_neg * sched["lambda_scale"]
    g = torch.Generator().manual_seed(seed)
    for _ in range(sched["epochs"]):
        perm = torch.randperm(len(tr), generator=g)
        for s in range(0, len(tr), 64):
            b = perm[s : s + 64]
            logits, _ = net(x[b])
            loss = F.cross_entropy(logits, y[b])
            if len(ann_idx):
                _, a = net(ax)
                la, _, _ = attention_loss(a, nm, pm, lam, beta_pos)
                loss = loss + la
            opt.zero_grad()
            loss.backward()
            opt.step()
    net.eval()
    return net


PROVIDERS: dict[tuple[str, str], Callable[..., Any]] = {
    ("model_2", "train"): model_2_train,
    ("model_2", "evaluate"): model_2_evaluate,
    ("model_1", "train"): model_1_train,
}


def run_model(actor: str, operation: str, **inputs: Any) -> Any:
    """Single entry point for every model step in the design."""
    return PROVIDERS[(actor, operation)](**inputs)
