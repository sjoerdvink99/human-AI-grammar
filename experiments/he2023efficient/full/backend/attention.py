"""tool_1 (feature visualization method): Grad-CAM attention maps.

`gradcam` is differentiable (create_graph=True), so tool_2 can turn it into an
attention-guidance loss that model_1 can be trained on.
"""
from __future__ import annotations

import numpy as np
import torch
import torch.nn.functional as F


def gradcam(model, x: torch.Tensor, target: torch.Tensor, create_graph: bool = False) -> torch.Tensor:
    """Return (B, H, W) non-negative attention maps that sum to 1 per image."""
    feats, logits = model.forward_features(x)
    score = logits.gather(1, target[:, None]).sum()
    grads = torch.autograd.grad(score, feats, create_graph=create_graph)[0]
    weights = grads.mean(dim=(2, 3), keepdim=True)
    cam = F.relu((weights * feats).sum(1, keepdim=True))
    cam = F.interpolate(cam, size=x.shape[-2:], mode="bilinear", align_corners=False)[:, 0]
    cam = cam + 1e-8
    return cam / cam.sum(dim=(1, 2), keepdim=True)


def compute_attention_maps(model, images: np.ndarray, labels: np.ndarray, batch: int = 128) -> np.ndarray:
    """[tool_1 translate]: classifier_1 + dataset_1 -> attention_maps_1 (N, 64, 64), sum-normalised."""
    from .classifier import to_tensor

    model.eval()
    out = []
    for s in range(0, len(images), batch):
        x = to_tensor(images[s : s + batch]).requires_grad_(False)
        t = torch.as_tensor(labels[s : s + batch], dtype=torch.long)
        cam = gradcam(model, x, t, create_graph=False)
        out.append(cam.detach().numpy())
    return np.concatenate(out).astype(np.float32)
