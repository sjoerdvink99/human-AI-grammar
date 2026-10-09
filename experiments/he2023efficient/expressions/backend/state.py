"""Session state: one field per representation in the design (named after its id)."""
from __future__ import annotations

import threading
from dataclasses import dataclass, field
from typing import Any, Literal, Optional

import numpy as np
from pydantic import BaseModel, Field

from .classifier import AttnNet, metrics, predict, pretrain
from .data import CLASS_NAMES, Dataset, make_dataset


class Settings(BaseModel):
    """settings_1 (instruction record)."""

    split: Literal["train", "test"] = "train"
    target_class: Literal["all", "horizontal", "vertical"] = "all"
    sample_size: int = Field(300, ge=10, le=2000)
    n_components: int = Field(4, ge=1, le=10)
    views_per_component: int = Field(3, ge=1, le=12)
    selection: Literal["representative", "atypical"] = "representative"
    region_threshold: float = Field(0.4, ge=0.0, le=1.0)
    region_dilation: int = Field(0, ge=0, le=3)
    positive_radius: int = Field(1, ge=0, le=3)
    lambda_neg: float = Field(5.0, ge=0.0, le=100.0)
    beta_pos: float = Field(0.5, ge=0.0, le=10.0)
    lr: float = Field(3e-3, gt=0.0, le=0.05)


FineTuneRequest = Literal["gentle", "standard", "strong"]  # fine_tune_request_1 (instruction categorical)


@dataclass
class ClassifierVersion:
    version: int
    net: AttnNet
    metrics: dict
    note: str


@dataclass
class Session:
    dataset: Dataset
    classifier_versions: list[ClassifierVersion]
    active: int = 0  # index into classifier_versions
    stage: str = "specify_settings"
    settings: Optional[Settings] = None
    attention_maps: Optional[dict] = None  # {indices, attention, maps}
    mixture: Optional[dict] = None
    scores: Optional[list[dict]] = None
    candidate_views: Optional[list[dict]] = None
    annotations: dict = field(default_factory=dict)  # positive_points + negative_points per view
    negative_regions: Optional[list[dict]] = None
    loss: Optional[dict] = None
    fine_tune_request: Optional[str] = None
    lock: threading.Lock = field(default_factory=threading.Lock)

    @property
    def classifier(self) -> AttnNet:
        return self.classifier_versions[self.active].net

    def reset_round(self, keep_settings: bool = True) -> None:
        """Back to the start state of the loop: dataset + classifier (+ settings)."""
        self.attention_maps = self.mixture = self.scores = self.candidate_views = None
        self.annotations = {}
        self.negative_regions = self.loss = self.fine_tune_request = None
        if not keep_settings:
            self.settings = None
        self.stage = "specify_settings"

    def add_version(self, net: AttnNet, note: str) -> ClassifierVersion:
        v = ClassifierVersion(len(self.classifier_versions) + 1, net, metrics(net, self.dataset), note)
        self.classifier_versions.append(v)
        self.active = len(self.classifier_versions) - 1
        return v

    def dataset_table(self) -> list[dict]:
        pred, conf, _ = predict(self.classifier, self.dataset.images)
        rows = self.dataset.rows()
        for r, p, c in zip(rows, pred, conf):
            r["pred"] = CLASS_NAMES[int(p)]
            r["confidence"] = round(float(c), 3)
        return rows

    def public(self) -> dict[str, Any]:
        return {
            "stage": self.stage,
            "settings": self.settings.model_dump() if self.settings else Settings().model_dump(),
            "settings_submitted": self.settings is not None,
            "classifier": {
                "active_version": self.classifier_versions[self.active].version,
                "versions": [
                    {"version": v.version, "metrics": v.metrics, "note": v.note} for v in self.classifier_versions
                ],
            },
            "attention_maps": self.attention_maps["maps"] if self.attention_maps else None,
            "mixture": {k: v for k, v in self.mixture.items() if not k.startswith("_")} if self.mixture else None,
            "scores": self.scores,
            "candidate_views": [{k: v for k, v in cv.items() if k != "attention"} for cv in self.candidate_views]
            if self.candidate_views
            else None,
            "annotations": self.annotations,
            "negative_regions": self.negative_regions,
            "loss": self.loss,
            "fine_tune_request": self.fine_tune_request,
        }


def new_session(seed: int = 0) -> Session:
    ds = make_dataset(seed=seed)
    net = pretrain(ds, seed=seed)
    s = Session(dataset=ds, classifier_versions=[])
    s.add_version(net, "baseline (pre-trained)")
    return s
