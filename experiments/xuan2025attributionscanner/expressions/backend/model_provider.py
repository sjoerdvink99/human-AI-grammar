"""The single entry point for every `[model …]` step in the design.

`[model extract]` and `[model assign]` are performed by the classifier under
analysis. Swap `PROVIDER` to change who performs them.
"""
from __future__ import annotations

from typing import Any, Callable

import numpy as np
import torch

from .classifier import SmallCNN, to_tensor


def _torch_provider(op: str, classifier: SmallCNN, payload: np.ndarray) -> Any:
    with torch.no_grad():
        if op == "extract":  # images_1 -> features_1 (activation maps)
            out = [classifier.activations(to_tensor(payload[i:i + 256])) for i in range(0, len(payload), 256)]
            return torch.cat(out).numpy()
        if op == "assign":  # features_1 -> predictions_1 + confidences_1
            pooled = torch.from_numpy(payload).mean(dim=(2, 3))
            probs = torch.softmax(classifier.head(pooled), dim=1).numpy()
            return probs.argmax(1), probs.max(1), probs
    raise ValueError(f"unknown model op {op}")


PROVIDER: Callable[[str, SmallCNN, np.ndarray], Any] = _torch_provider


def run_model(op: str, classifier: SmallCNN, payload: np.ndarray) -> Any:
    return PROVIDER(op, classifier, payload)
