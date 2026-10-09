"""classifier_1 (artifact numeric): a small CNN whose prediction is pooled through a
spatial attention map, so the attention it reports is the attention it actually uses."""
from __future__ import annotations

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

from .data import Dataset

GRID = 8  # attention map is GRID x GRID cells; each cell covers 4x4 pixels
CELL = 32 // GRID


class AttnNet(nn.Module):
    def __init__(self, n_classes: int = 2):
        super().__init__()
        self.c1 = nn.Conv2d(3, 16, 3, padding=1)
        self.c2 = nn.Conv2d(16, 32, 3, padding=1)
        self.c3 = nn.Conv2d(32, 32, 3, padding=1)
        self.score = nn.Conv2d(32, 1, 1)
        self.head = nn.Linear(32, n_classes)

    def forward(self, x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        h = F.relu(self.c1(x))
        h = F.max_pool2d(F.relu(self.c2(h)), 2)
        h = F.max_pool2d(F.relu(self.c3(h)), 2)  # [B, 32, 8, 8]
        b = h.shape[0]
        attn = torch.softmax(self.score(h).view(b, -1), dim=1)  # [B, 64]
        pooled = torch.einsum("bn,bcn->bc", attn, h.view(b, 32, -1))
        return self.head(pooled), attn.view(b, GRID, GRID)


def pretrain(ds: Dataset, epochs: int = 4, seed: int = 0) -> AttnNet:
    torch.manual_seed(seed)
    net = AttnNet()
    opt = torch.optim.Adam(net.parameters(), lr=2e-3)
    idx = ds.indices("train")
    x = torch.from_numpy(ds.images[idx])
    y = torch.from_numpy(ds.labels[idx])
    g = torch.Generator().manual_seed(seed)
    for _ in range(epochs):
        perm = torch.randperm(len(idx), generator=g)
        for s in range(0, len(idx), 64):
            b = perm[s : s + 64]
            logits, _ = net(x[b])
            loss = F.cross_entropy(logits, y[b])
            opt.zero_grad()
            loss.backward()
            opt.step()
    return net


@torch.no_grad()
def predict(net: AttnNet, images: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Returns (pred, confidence, attention [N, 8, 8])."""
    net.eval()
    preds, confs, attns = [], [], []
    for s in range(0, len(images), 256):
        logits, attn = net(torch.from_numpy(images[s : s + 256]))
        p = torch.softmax(logits, 1)
        c, k = p.max(1)
        preds.append(k.numpy())
        confs.append(c.numpy())
        attns.append(attn.numpy())
    return np.concatenate(preds), np.concatenate(confs), np.concatenate(attns)


def metrics(net: AttnNet, ds: Dataset) -> dict:
    pred, _, attn = predict(net, ds.images)
    out = {}
    for name, idx in (
        ("train_acc", ds.indices("train")),
        ("test_acc", ds.indices("test")),
        ("conflict_acc", ds.conflict_indices()),
    ):
        out[name] = float((pred[idx] == ds.labels[idx]).mean())
    # attention mass on the marker cells (diagnostic; the marker covers cells 0..1 x 0..1)
    m = ds.has_marker & (ds.split == "test")
    out["marker_attention"] = float(attn[m][:, :2, :2].sum(axis=(1, 2)).mean()) if m.any() else 0.0
    return out
