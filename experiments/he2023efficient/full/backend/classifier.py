"""model_1 (deep neural network image classifier): classifier_N (artifact numeric)."""
from __future__ import annotations

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

torch.set_num_threads(max(1, torch.get_num_threads()))


def to_tensor(images: np.ndarray) -> torch.Tensor:
    x = torch.as_tensor(images, dtype=torch.float32).permute(0, 3, 1, 2) / 255.0
    return (x - 0.5) / 0.5


class SmallCNN(nn.Module):
    def __init__(self, n_classes: int):
        super().__init__()
        self.block1 = nn.Sequential(nn.Conv2d(3, 32, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2))  # 32
        self.block2 = nn.Sequential(nn.Conv2d(32, 64, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2))  # 16
        self.block3 = nn.Sequential(nn.Conv2d(64, 64, 3, padding=1), nn.ReLU())
        self.block4 = nn.Sequential(nn.Conv2d(64, 96, 3, padding=1), nn.ReLU())  # Grad-CAM layer, 16x16
        self.fc = nn.Linear(96, n_classes)

    def forward_features(self, x):
        f = self.block4(self.block3(self.block2(self.block1(x))))
        logits = self.fc(f.mean(dim=(2, 3)))
        return f, logits

    def forward(self, x):
        return self.forward_features(x)[1]


def pretrain(ds, epochs: int = 6, seed: int = 0, log=print) -> SmallCNN:
    torch.manual_seed(seed)
    model = SmallCNN(len(ds.classes))
    idx = ds.indices("pretrain")
    X, Y = ds.images[idx], ds.labels[idx]
    opt = torch.optim.Adam(model.parameters(), lr=2e-3)
    rng = np.random.default_rng(seed)
    for ep in range(epochs):
        model.train()
        order = rng.permutation(len(idx))
        for s in range(0, len(order), 64):
            b = order[s : s + 64]
            loss = F.cross_entropy(model(to_tensor(X[b])), torch.as_tensor(Y[b]))
            opt.zero_grad(); loss.backward(); opt.step()
        log(f"pretrain epoch {ep + 1}/{epochs} loss={loss.item():.3f}")
    return model


@torch.no_grad()
def predict(model, images: np.ndarray, batch: int = 256):
    model.eval()
    probs = []
    for s in range(0, len(images), batch):
        probs.append(F.softmax(model(to_tensor(images[s : s + batch])), 1).numpy())
    p = np.concatenate(probs)
    return p.argmax(1), p.max(1)


def evaluate_classifier(model, ds, attention_fn) -> dict:
    """Metrics that describe the classifier: accuracy, plus for synthetic data how much it relies on the tag."""
    m = {}
    for split in ("val", "test"):
        idx = ds.indices(split)
        if len(idx) == 0:
            continue
        pred, _ = predict(model, ds.images[idx])
        m[f"{split}_accuracy"] = float((pred == ds.labels[idx]).mean())
    if ds.tag_mask is not None:
        idx = ds.indices("test")
        cams = attention_fn(model, ds.images[idx], ds.labels[idx])
        m["attention_on_tag"] = float((cams * ds.tag_mask[idx]).sum((1, 2)).mean())
    return m


def fine_tune(model, ds, guidance: dict, settings, log=print):
    """[model_1 train]: classifier_N + guidance (masks from loss_N) -> classifier_N+1.

    guidance: {image_id: {"pos": HxW float mask or None, "neg": HxW float mask or None}}
    Objective = cross-entropy + guidance_weight * attention-guidance loss on the annotated images,
    and cross-entropy alone on a replay sample of the pool. The replay keeps accuracy from drifting.
    """
    from .attention import gradcam
    from .guidance import guidance_loss_torch

    rng = np.random.default_rng()
    ann_ids = np.array(sorted(guidance.keys()), dtype=int)
    pool = ds.indices("pool")
    opt = torch.optim.Adam(model.parameters(), lr=settings.learning_rate)
    history = []
    for ep in range(settings.epochs):
        model.train()
        order = rng.permutation(ann_ids)
        for s in range(0, len(order), 16):
            b = order[s : s + 16]
            replay = rng.choice(pool, size=min(settings.replay_size, len(pool)), replace=False)
            xb = to_tensor(ds.images[b]); yb = torch.as_tensor(ds.labels[b])
            xr = to_tensor(ds.images[replay]); yr = torch.as_tensor(ds.labels[replay])
            cam = gradcam(model, xb, yb, create_graph=True)
            g = guidance_loss_torch(cam, [guidance[int(i)] for i in b])
            ce = F.cross_entropy(model(torch.cat([xb, xr])), torch.cat([yb, yr]))
            loss = ce + settings.guidance_weight * g
            opt.zero_grad(); loss.backward(); opt.step()
        history.append({"epoch": ep + 1, "ce": float(ce.item()), "guidance": float(g.item())})
        log(f"fine-tune epoch {ep + 1}/{settings.epochs} ce={ce.item():.3f} guidance={g.item():.3f}")
    return history
