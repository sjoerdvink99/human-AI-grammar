"""tool_1: gradient-based model attribution (Grad-CAM on the last conv layer).

[tool_1 extract] gradcam_extract           features + predictions -> attribution_masks
[tool_1 compose] compose_weighted_features features + attribution_masks -> weighted_features
"""
from __future__ import annotations

import numpy as np
import torch
import torch.nn.functional as F

from .classifier import Classifier
from .dataset import SIZE


def gradcam_extract(clf: Classifier, features: np.ndarray, predictions: np.ndarray,
                    batch: int = 512) -> np.ndarray:
    """Grad-CAM maps for the predicted class, upsampled to image size, scaled to [0, 1]."""
    masks = []
    clf.net.eval()
    for i in range(0, len(features), batch):
        fm = torch.from_numpy(features[i:i + batch]).requires_grad_(True)
        logits = clf.net.head(fm.mean(dim=(2, 3)))
        sel = logits.gather(1, torch.from_numpy(predictions[i:i + batch]).view(-1, 1)).sum()
        (grad,) = torch.autograd.grad(sel, fm)
        alpha = grad.mean(dim=(2, 3), keepdim=True)
        cam = F.relu((alpha * fm).sum(1, keepdim=True)).detach()
        cam = F.interpolate(cam, size=(SIZE, SIZE), mode="bilinear", align_corners=False)[:, 0]
        mx = cam.flatten(1).max(1).values.view(-1, 1, 1).clamp_min(1e-8)
        masks.append((cam / mx).numpy())
    return np.concatenate(masks).astype(np.float32)


def compose_weighted_features(features: np.ndarray, masks: np.ndarray) -> np.ndarray:
    """Attribution-weighted spatial pooling of the feature maps, L2-normalised. [N, C]."""
    n, c, h, w = features.shape
    m = torch.from_numpy(masks).unsqueeze(1)
    m = F.adaptive_avg_pool2d(m, (h, w)).numpy()[:, 0]          # mask at feature resolution
    m = m / np.clip(m.sum(axis=(1, 2), keepdims=True), 1e-8, None)
    wf = np.einsum("nchw,nhw->nc", features, m)
    return (wf / np.clip(np.linalg.norm(wf, axis=1, keepdims=True), 1e-8, None)).astype(np.float32)
