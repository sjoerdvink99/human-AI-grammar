"""Learned components.

model_1 — object detection proposal generator (Faster R-CNN, used class-agnostically).
model_2 — vision-language model (CLIP ViT-B/32), frozen; encodes images and texts.
model_3 — large language model, see llm.py.
"""
from __future__ import annotations

import threading

import numpy as np
import torch
from PIL import Image

_lock = threading.Lock()
_detector = None
_vlm = None


def _device() -> str:
    return "mps" if torch.backends.mps.is_available() else "cpu"


class ProposalGenerator:
    """model_1 extract: object proposals from a source image."""

    def __init__(self, score_thresh: float = 0.3, max_per_image: int = 20, min_side: int = 24):
        from torchvision.models.detection import (
            FasterRCNN_ResNet50_FPN_V2_Weights,
            fasterrcnn_resnet50_fpn_v2,
        )

        self.weights = FasterRCNN_ResNet50_FPN_V2_Weights.DEFAULT
        self.model = fasterrcnn_resnet50_fpn_v2(weights=self.weights, box_score_thresh=0.05).eval()
        self.device = _device()
        try:
            self.model.to(self.device)
        except Exception:
            self.device = "cpu"
            self.model.to("cpu")
        self.transform = self.weights.transforms()
        self.score_thresh = score_thresh
        self.max_per_image = max_per_image
        self.min_side = min_side

    @torch.no_grad()
    def propose(self, img: Image.Image) -> list[tuple[list[float], float]]:
        from torchvision.ops import nms

        x = self.transform(img).to(self.device)
        try:
            out = self.model([x])[0]
        except Exception:
            # Some ops are not implemented on MPS: fall back to CPU once.
            self.device = "cpu"
            self.model.to("cpu")
            out = self.model([x.cpu()])[0]
        boxes, scores = out["boxes"].cpu(), out["scores"].cpu()
        keep = scores >= self.score_thresh
        boxes, scores = boxes[keep], scores[keep]
        # class-agnostic: merge overlapping boxes of different COCO classes
        keep = nms(boxes, scores, 0.6)[: self.max_per_image]
        res = []
        for b, s in zip(boxes[keep].tolist(), scores[keep].tolist()):
            if b[2] - b[0] >= self.min_side and b[3] - b[1] >= self.min_side:
                res.append(([round(v, 1) for v in b], round(float(s), 4)))
        return res


class VisionLanguageModel:
    """model_2: CLIP image / text encoder producing L2-normalised vectors."""

    name = "openai/clip-vit-base-patch32"

    def __init__(self):
        from transformers import CLIPModel, CLIPProcessor

        self.model = CLIPModel.from_pretrained(self.name).eval()
        self.processor = CLIPProcessor.from_pretrained(self.name)
        self.device = _device()
        self.model.to(self.device)
        self.dim = self.model.config.projection_dim

    @staticmethod
    def _feat(out) -> torch.Tensor:
        # transformers returns a tensor (<=4.x) or an output object (newer versions)
        if isinstance(out, torch.Tensor):
            return out
        for attr in ("image_embeds", "text_embeds", "pooler_output"):
            if getattr(out, attr, None) is not None:
                return getattr(out, attr)
        raise TypeError(f"Unexpected CLIP output {type(out)}")

    @torch.no_grad()
    def encode_images(self, images: list[Image.Image], batch: int = 64) -> np.ndarray:
        outs = []
        for i in range(0, len(images), batch):
            inp = self.processor(images=[im.convert("RGB") for im in images[i : i + batch]], return_tensors="pt")
            f = self._feat(self.model.get_image_features(pixel_values=inp["pixel_values"].to(self.device)))
            outs.append(torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy())
        return np.concatenate(outs) if outs else np.zeros((0, self.dim), np.float32)

    @torch.no_grad()
    def encode_texts(self, texts: list[str]) -> np.ndarray:
        inp = self.processor(text=texts, return_tensors="pt", padding=True, truncation=True)
        f = self._feat(
            self.model.get_text_features(
                input_ids=inp["input_ids"].to(self.device), attention_mask=inp["attention_mask"].to(self.device)
            )
        )
        return torch.nn.functional.normalize(f.float(), dim=-1).cpu().numpy()

    def class_similarity(self, class_name: str, emb: np.ndarray) -> np.ndarray:
        """model_2 evaluate: image-to-class cosine similarity."""
        t = self.encode_texts([f"a photo of a {class_name}."])[0]
        return emb @ t


def proposal_generator() -> ProposalGenerator:
    global _detector
    with _lock:
        if _detector is None:
            _detector = ProposalGenerator()
        return _detector


def vlm() -> VisionLanguageModel:
    global _vlm
    with _lock:
        if _vlm is None:
            _vlm = VisionLanguageModel()
        return _vlm
