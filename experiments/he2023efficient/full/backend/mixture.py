"""model_2 (probabilistic model): a Gaussian mixture fitted to attention distributions.

[model_2 train]    attention_maps_1 -> mixture_1
[model_2 evaluate] mixture_1 + attention_maps_1 -> scores_1 (informativeness for each image)
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from sklearn.decomposition import PCA
from sklearn.mixture import GaussianMixture

GRID = 8


def attention_features(maps: np.ndarray) -> np.ndarray:
    """Describe each attention distribution as an 8x8 grid of attention mass, plus its entropy."""
    n, h, w = maps.shape
    grid = maps.reshape(n, GRID, h // GRID, GRID, w // GRID).sum((2, 4)).reshape(n, -1)
    ent = -(maps.reshape(n, -1) * np.log(maps.reshape(n, -1) + 1e-12)).sum(1, keepdims=True)
    return np.concatenate([grid, ent / np.log(h * w)], 1)


@dataclass
class Mixture:
    pca: PCA
    gmm: GaussianMixture
    weights: list[float]
    mean_maps: np.ndarray  # (K, GRID, GRID): mean attention grid of each component


def train_mixture(maps: np.ndarray, n_components: int, seed: int = 0) -> Mixture:
    X = attention_features(maps)
    pca = PCA(n_components=min(8, X.shape[1], len(X) - 1), random_state=seed).fit(X)
    Z = pca.transform(X)
    gmm = GaussianMixture(n_components=n_components, covariance_type="full", reg_covar=1e-4, random_state=seed).fit(Z)
    resp = gmm.predict_proba(Z)
    grids = X[:, : GRID * GRID]
    mean_maps = (resp.T @ grids) / (resp.sum(0)[:, None] + 1e-12)
    return Mixture(pca, gmm, gmm.weights_.tolist(), mean_maps.reshape(-1, GRID, GRID))


def evaluate_informativeness(mix: Mixture, maps: np.ndarray, strategy: str) -> dict:
    """Score each attention map. Returns a dict of arrays: score, component, ambiguity, atypicality.

    - ambiguity: entropy of the component posterior. The attention lies between modes.
    - atypicality: negative log-likelihood under the mixture. The attention is unusual.
    - combined: mean of the z-scores of the two.
    """
    Z = mix.pca.transform(attention_features(maps))
    resp = mix.gmm.predict_proba(Z)
    amb = -(resp * np.log(resp + 1e-12)).sum(1)
    aty = -mix.gmm.score_samples(Z)
    z = lambda v: (v - v.mean()) / (v.std() + 1e-9)
    score = {"ambiguity": z(amb), "atypicality": z(aty), "combined": (z(amb) + z(aty)) / 2}[strategy]
    return {"score": score, "component": resp.argmax(1), "ambiguity": amb, "atypicality": aty}
