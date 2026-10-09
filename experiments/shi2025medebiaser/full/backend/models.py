"""CNN classifiers, [tool train] (initial + attention-guided fine-tuning) and Grad-CAM heatmaps."""
from __future__ import annotations

import copy
import os
import random
from pathlib import Path
from typing import Callable

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image

DEVICE = torch.device(os.environ.get("DEVICE", "cpu"))
MEAN, STD = 0.5, 0.25

MODEL_CHOICES = {
    "simple_cnn": "Simple CNN (4 conv blocks, fast, fine 16×16 attention)",
    "resnet18": "ResNet-18 (randomly initialised, slower, coarse attention)",
    "mobilenet_v3_small": "MobileNetV3-Small (randomly initialised, light)",
}


class CamNet(nn.Module):
    """Any classifier split into `features` (last conv activations) and `head` (pool + linear)."""

    def __init__(self, features: nn.Module, channels: int, n_labels: int):
        super().__init__()
        self.features = features
        self.fc = nn.Linear(channels, n_labels)

    def head(self, a: torch.Tensor) -> torch.Tensor:
        return self.fc(a.mean(dim=(2, 3)))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.head(self.features(x))


def _block(cin, cout, pool=True):
    layers = [nn.Conv2d(cin, cout, 3, padding=1), nn.BatchNorm2d(cout), nn.ReLU(inplace=True)]
    if pool:
        layers.append(nn.MaxPool2d(2))
    return layers


def build_model(choice: str, n_labels: int) -> CamNet:
    if choice == "simple_cnn":
        feats = nn.Sequential(*_block(3, 16), *_block(16, 32), *_block(32, 64), *_block(64, 128, pool=False))
        return CamNet(feats, 128, n_labels)
    if choice == "resnet18":
        from torchvision.models import resnet18
        m = resnet18(weights=None)
        feats = nn.Sequential(m.conv1, m.bn1, m.relu, m.maxpool, m.layer1, m.layer2, m.layer3, m.layer4)
        return CamNet(feats, 512, n_labels)
    if choice == "mobilenet_v3_small":
        from torchvision.models import mobilenet_v3_small
        m = mobilenet_v3_small(weights=None)
        return CamNet(m.features, 576, n_labels)
    raise ValueError(f"unknown model choice {choice}")


class ImageCache:
    """Loads and normalises images once per image size."""

    def __init__(self, root: Path, size: int):
        self.root, self.size = root, size
        self._t: dict[str, torch.Tensor] = {}

    def get(self, image_id: str) -> torch.Tensor:
        if image_id not in self._t:
            im = Image.open(self.root / image_id).convert("RGB").resize((self.size, self.size))
            a = (np.asarray(im, dtype=np.float32) / 255.0 - MEAN) / STD
            self._t[image_id] = torch.from_numpy(a).permute(2, 0, 1).contiguous()
        return self._t[image_id]

    def batch(self, ids: list[str]) -> torch.Tensor:
        return torch.stack([self.get(i) for i in ids]).to(DEVICE)


def save_classifier(model: CamNet, path: Path, meta: dict):
    torch.save({"state_dict": model.state_dict(), "meta": meta}, path)


def load_classifier(path: Path) -> tuple[CamNet, dict]:
    ck = torch.load(path, map_location=DEVICE, weights_only=False)
    meta = ck["meta"]
    m = build_model(meta["model_choice"], len(meta["label_names"])).to(DEVICE)
    m.load_state_dict(ck["state_dict"])
    m.eval()
    return m, meta


def _batches(ids: list[str], bs: int, shuffle: bool, rng: random.Random):
    ids = ids[:]
    if shuffle:
        rng.shuffle(ids)
    for i in range(0, len(ids), bs):
        yield ids[i:i + bs]


def train_classifier(model_choice: str, cache: ImageCache, train_ids: list[str], label_of: Callable[[list[str]], torch.Tensor],
                     cfg: dict, progress: Callable[[dict], None]) -> CamNet:
    """[tool train] (process 1): supervised multi-label training with BCE."""
    torch.manual_seed(cfg["seed"])
    rng = random.Random(cfg["seed"])
    n_labels = label_of(train_ids[:1]).shape[1]
    model = build_model(model_choice, n_labels).to(DEVICE)
    opt = torch.optim.Adam(model.parameters(), lr=cfg["learning_rate"])
    pos = label_of(train_ids).float().mean(0).clamp(0.02, 0.98)
    pos_weight = ((1 - pos) / pos).to(DEVICE)
    for ep in range(cfg["epochs"]):
        model.train()
        tot, n = 0.0, 0
        for b in _batches(train_ids, cfg["batch_size"], True, rng):
            x, y = cache.batch(b), label_of(b).float().to(DEVICE)
            loss = F.binary_cross_entropy_with_logits(model(x), y, pos_weight=pos_weight)
            opt.zero_grad()
            loss.backward()
            opt.step()
            tot += loss.item() * len(b)
            n += len(b)
        progress({"epoch": ep + 1, "epochs": cfg["epochs"], "loss": tot / max(1, n)})
    model.eval()
    return model


def grad_cam(model: CamNet, x: torch.Tensor, label_idx: int | torch.Tensor, differentiable: bool = False) -> torch.Tensor:
    """Grad-CAM at the last conv layer. Returns (B, h, w) maps, each normalised to max 1.

    label_idx may be an int or a (B,) tensor of per-sample label indices.
    """
    a = model.features(x)
    logits = model.head(a)
    if isinstance(label_idx, int):
        score = logits[:, label_idx].sum()
    else:
        score = logits.gather(1, label_idx.view(-1, 1).to(logits.device)).sum()
    g = torch.autograd.grad(score, a, create_graph=differentiable)[0]
    w = g.mean(dim=(2, 3), keepdim=True)
    cam = F.relu((w * a).sum(1))
    cam = cam / (cam.flatten(1).max(1).values.view(-1, 1, 1) + 1e-8)
    return cam


def heatmaps_for(model: CamNet, cache: ImageCache, ids: list[str], n_labels: int, bs: int = 32) -> dict[str, np.ndarray]:
    """[tool translate] -> heatmaps_1: Grad-CAM for every image and every label, upsampled to image size.

    Returns {image_id: array (n_labels, size, size) float16 in [0,1]}.
    """
    out: dict[str, np.ndarray] = {}
    model.eval()
    for b in _batches(ids, bs, False, random.Random(0)):
        x = cache.batch(b).requires_grad_(False)
        maps = []
        for j in range(n_labels):
            cam = grad_cam(model, x, j).detach()
            cam = F.interpolate(cam[:, None], size=(cache.size, cache.size), mode="bilinear", align_corners=False)[:, 0]
            maps.append(cam.cpu().numpy())
        stacked = np.stack(maps, axis=1).astype(np.float16)
        for i, im in enumerate(b):
            out[im] = stacked[i]
    return out


@torch.no_grad()
def predict_probs(model: CamNet, cache: ImageCache, ids: list[str], bs: int = 64) -> np.ndarray:
    model.eval()
    res = []
    for b in _batches(ids, bs, False, random.Random(0)):
        res.append(torch.sigmoid(model(cache.batch(b))).cpu().numpy())
    return np.concatenate(res) if res else np.zeros((0, 0))


def attention_loss(cam: torch.Tensor, mask: torch.Tensor) -> torch.Tensor:
    """Fraction of Grad-CAM mass that falls outside the guidance polygon (mask=1 inside)."""
    m = F.adaptive_avg_pool2d(mask[:, None], cam.shape[-2:])[:, 0]
    outside = (cam * (1 - m)).flatten(1).sum(1)
    total = cam.flatten(1).sum(1) + 1e-6
    return (outside / total).mean()


def finetune_classifier(base: CamNet, cache: ImageCache, train_ids: list[str], label_of: Callable[[list[str]], torch.Tensor],
                        guidance: list[dict], cfg: dict, progress: Callable[[dict], None]) -> CamNet:
    """[tool train] (processes 2 and 3): fine-tune with prediction loss + attention loss.

    guidance items: {"image": id, "label_idx": int, "mask": np.ndarray (size,size) 0/1}
    """
    torch.manual_seed(cfg["seed"])
    rng = random.Random(cfg["seed"])
    model = copy.deepcopy(base).to(DEVICE)
    opt = torch.optim.Adam(model.parameters(), lr=cfg["learning_rate"] * 0.3)
    lam = cfg["attention_loss_weight"]
    g_ids = [g["image"] for g in guidance]
    g_lab = torch.tensor([g["label_idx"] for g in guidance], dtype=torch.long)
    g_mask = torch.from_numpy(np.stack([g["mask"] for g in guidance]).astype(np.float32)).to(DEVICE)
    pos = label_of(train_ids).float().mean(0).clamp(0.02, 0.98)
    pos_weight = ((1 - pos) / pos).to(DEVICE)
    gb = min(16, len(guidance))
    for ep in range(cfg["finetune_epochs"]):
        tot_p, tot_a, steps = 0.0, 0.0, 0
        for b in _batches(train_ids, cfg["batch_size"], True, rng):
            # BatchNorm stays frozen (eval mode) during fine-tuning: keeps the running statistics of
            # classifier_1 valid and makes the double-backward through Grad-CAM stable.
            model.eval()
            x, y = cache.batch(b), label_of(b).float().to(DEVICE)
            l_pred = F.binary_cross_entropy_with_logits(model(x), y, pos_weight=pos_weight)
            # guided samples: prediction loss + attention loss
            sel = rng.sample(range(len(guidance)), gb)
            gx = cache.batch([g_ids[i] for i in sel])
            gy = label_of([g_ids[i] for i in sel]).float().to(DEVICE)
            cam = grad_cam(model, gx, g_lab[sel], differentiable=True)
            l_att = attention_loss(cam, g_mask[sel])
            l_gpred = F.binary_cross_entropy_with_logits(model(gx), gy, pos_weight=pos_weight)
            loss = l_pred + l_gpred + lam * l_att
            opt.zero_grad()
            loss.backward()
            opt.step()
            tot_p += l_pred.item()
            tot_a += l_att.item()
            steps += 1
        progress({"epoch": ep + 1, "epochs": cfg["finetune_epochs"], "loss": tot_p / max(1, steps),
                  "attention_loss": tot_a / max(1, steps)})
    model.eval()
    return model
