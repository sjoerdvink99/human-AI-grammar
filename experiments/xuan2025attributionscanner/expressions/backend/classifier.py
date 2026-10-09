"""classifier_N: a small CNN whose last conv block feeds global average pooling
and a linear head (so class activation maps are exact)."""
from __future__ import annotations

import copy

import numpy as np
import torch
from torch import nn

torch.set_num_threads(max(1, torch.get_num_threads()))


class SmallCNN(nn.Module):
    def __init__(self, n_classes: int, width: int = 48):
        super().__init__()
        self.body = nn.Sequential(
            nn.Conv2d(3, 24, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),       # 32
            nn.Conv2d(24, width, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),   # 16
            nn.Conv2d(width, width, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),  # 8
            nn.Conv2d(width, width, 3, padding=1), nn.ReLU(),
        )
        self.head = nn.Linear(width, n_classes)

    def activations(self, x: torch.Tensor) -> torch.Tensor:
        return self.body(x)  # [B, C, 8, 8]

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.head(self.activations(x).mean(dim=(2, 3)))


def to_tensor(images: np.ndarray) -> torch.Tensor:
    return torch.from_numpy(images).permute(0, 3, 1, 2).float() / 255.0


def train(model: SmallCNN, images: np.ndarray, labels: np.ndarray, epochs: int,
          lr: float = 2e-3, seed: int = 0) -> tuple[SmallCNN, list[dict]]:
    """Returns a trained *copy* of `model` and a per-epoch log."""
    torch.manual_seed(seed)
    model = copy.deepcopy(model)
    model.train()
    x, y = to_tensor(images), torch.from_numpy(labels)
    opt = torch.optim.Adam(model.parameters(), lr=lr)
    log = []
    for ep in range(epochs):
        perm = torch.randperm(len(x))
        tot, correct, n = 0.0, 0, 0
        for i in range(0, len(x), 64):
            idx = perm[i:i + 64]
            logits = model(x[idx])
            loss = nn.functional.cross_entropy(logits, y[idx])
            opt.zero_grad()
            loss.backward()
            opt.step()
            tot += loss.item() * len(idx)
            correct += (logits.argmax(1) == y[idx]).sum().item()
            n += len(idx)
        log.append({"epoch": ep + 1, "loss": tot / n, "accuracy": correct / n})
    model.eval()
    return model, log
