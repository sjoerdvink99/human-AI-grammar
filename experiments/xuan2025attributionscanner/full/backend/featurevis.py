"""tool_4: optimization-based feature visualization.

[tool_4 translate] visualize_slices: for every slice, synthesize an image whose last-layer
activation pattern matches the slice's mean attribution-weighted feature direction
(gradient ascent from noise with jitter, blur and total-variation regularisation).
"""
from __future__ import annotations

import numpy as np
import torch
import torch.nn.functional as F

from .classifier import MEAN, STD, Classifier
from .dataset import SIZE


def _blur(x: torch.Tensor) -> torch.Tensor:
    k = torch.tensor([1.0, 2.0, 1.0])
    k = (k[:, None] * k[None, :]) / 16
    k = k.view(1, 1, 3, 3).repeat(3, 1, 1, 1)
    return F.conv2d(F.pad(x, (1, 1, 1, 1), mode="reflect"), k, groups=3)


def _optimize(net, d: torch.Tensor, steps: int, init_scale: float, tv_weight: float,
              rng: np.random.Generator) -> np.ndarray:
    # parameterise at half resolution and upsample: suppresses high-frequency artefacts
    z0 = rng.normal(0, init_scale, (len(d), 3, SIZE // 2, SIZE // 2)).astype(np.float32)
    z = torch.from_numpy(z0).requires_grad_(True)
    opt = torch.optim.Adam([z], lr=0.05)

    def render():
        return torch.sigmoid(F.interpolate(z, size=(SIZE, SIZE), mode="bilinear", align_corners=False) * 2)

    for step in range(steps):
        x = render()
        dx, dy = rng.integers(-3, 4, 2)
        xj = torch.roll(x, shifts=(int(dx), int(dy)), dims=(2, 3))
        g = net.body((xj - MEAN) / STD).mean(dim=(2, 3))
        cos = F.cosine_similarity(g, d, dim=1)
        dot = (g * d).sum(1)
        tv = (x[:, :, 1:, :] - x[:, :, :-1, :]).abs().mean() + (x[:, :, :, 1:] - x[:, :, :, :-1]).abs().mean()
        loss = -(dot * cos.clamp_min(0.05) ** 2).mean() + tv_weight * tv
        opt.zero_grad()
        loss.backward()
        opt.step()
        if step % 20 == 0:
            with torch.no_grad():
                z.copy_(_blur(z))
    with torch.no_grad():
        return (render().permute(0, 2, 3, 1).numpy() * 255).astype(np.uint8)


def visualize_slices(clf: Classifier, weighted_features: np.ndarray, memberships: np.ndarray,
                     steps: int = 160, seed: int = 0) -> dict[int, np.ndarray]:
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    slices = sorted(int(s) for s in np.unique(memberships))
    targets = np.stack([weighted_features[memberships == s].mean(0) for s in slices])
    d = torch.from_numpy(targets / np.linalg.norm(targets, axis=1, keepdims=True)).float()
    net = clf.net.eval()
    for p in net.parameters():
        p.requires_grad_(False)
    try:
        imgs = _optimize(net, d, steps, 0.5, 2.0, rng)
        # an optimisation that collapsed to a flat image (dead activations from the noise start)
        # is restarted from stronger noise with a weaker smoothness prior
        for attempt in range(3):
            flat = [i for i in range(len(slices)) if imgs[i].std() < 8]
            if not flat:
                break
            imgs[flat] = _optimize(net, d[flat], steps, 1.0 + attempt, 1.0 / (attempt + 1), rng)
    finally:
        for p in net.parameters():
            p.requires_grad_(True)
    return {s: imgs[i] for i, s in enumerate(slices)}
