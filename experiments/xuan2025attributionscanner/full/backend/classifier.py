"""classifier: the trained CNN (the design's `model` actor).

`Classifier` is the single swappable boundary for the two model steps of process 1:
  [model extract] -> Classifier.extract   (features)
  [model assign]  -> Classifier.assign    (predictions + confidences)
Any replacement must expose differentiable `body`/`head` modules, because tool_1
(gradient-based attribution) and tool_4 (feature visualization) need gradients.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

DEVICE = torch.device("cpu")
MEAN = torch.tensor([0.5, 0.5, 0.5]).view(1, 3, 1, 1)
STD = torch.tensor([0.25, 0.25, 0.25]).view(1, 3, 1, 1)


def to_tensor(images: np.ndarray) -> torch.Tensor:
    x = torch.from_numpy(images).float().permute(0, 3, 1, 2) / 255.0
    return (x - MEAN) / STD


class SmallCNN(nn.Module):
    def __init__(self, n_classes: int, width: int = 32):
        super().__init__()
        w = width

        def block(i, o):
            return nn.Sequential(nn.Conv2d(i, o, 3, padding=1), nn.BatchNorm2d(o), nn.ReLU())

        self.body = nn.Sequential(
            block(3, w), nn.MaxPool2d(2),          # 32
            block(w, w * 2), nn.MaxPool2d(2),      # 16
            block(w * 2, w * 4), nn.MaxPool2d(2),  # 8
            block(w * 4, w * 4),                   # 8x8 feature maps (last conv layer)
        )
        self.head = nn.Linear(w * 4, n_classes)

    def forward(self, x):
        fmap = self.body(x)
        return self.head(fmap.mean(dim=(2, 3)))


@dataclass
class Classifier:
    net: SmallCNN
    class_names: list[str]
    version: int
    train_log: list[dict]

    @torch.no_grad()
    def extract(self, images: np.ndarray, batch: int = 256) -> np.ndarray:
        """[model extract]: last-layer feature maps per image, float32 [N, C, 8, 8]."""
        self.net.eval()
        out = [self.net.body(to_tensor(images[i:i + batch])).numpy() for i in range(0, len(images), batch)]
        return np.concatenate(out).astype(np.float32)

    @torch.no_grad()
    def assign(self, features: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
        """[model assign]: predictions and confidences from the extracted features."""
        self.net.eval()
        logits = self.net.head(torch.from_numpy(features).mean(dim=(2, 3)))
        p = F.softmax(logits, 1)
        conf, pred = p.max(1)
        return pred.numpy().astype(np.int64), conf.numpy().astype(np.float32)

    def accuracy(self, images: np.ndarray, labels: np.ndarray) -> float:
        pred, _ = self.assign(self.extract(images))
        return float((pred == labels).mean())


def train(images: np.ndarray, labels: np.ndarray, class_names: list[str], version: int,
          epochs: int = 8, seed: int = 0, log=None) -> Classifier:
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    net = SmallCNN(len(class_names)).to(DEVICE)
    opt = torch.optim.Adam(net.parameters(), lr=2e-3)
    steps_per_epoch = (len(labels) + 63) // 64
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=3e-3, total_steps=epochs * steps_per_epoch)
    x_all = to_tensor(images)
    y_all = torch.from_numpy(labels)
    history = []
    for ep in range(epochs):
        net.train()
        perm = rng.permutation(len(labels))
        total = 0.0
        for i in range(0, len(perm), 64):
            idx = torch.from_numpy(perm[i:i + 64])
            x, y = x_all[idx], y_all[idx]
            if rng.random() < 0.5:
                x = torch.flip(x, dims=[3])
            loss = F.cross_entropy(net(x), y)
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
            total += loss.item() * len(idx)
        history.append({"epoch": ep + 1, "loss": total / len(labels)})
        if log:
            log(f"classifier_{version}: epoch {ep + 1}/{epochs} loss {total / len(labels):.3f}")
    net.eval()
    return Classifier(net, class_names, version, history)
