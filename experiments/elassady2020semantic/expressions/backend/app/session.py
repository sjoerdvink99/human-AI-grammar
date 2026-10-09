"""In-memory application state, one field per representation in the design (without version)."""
from __future__ import annotations

import copy
import threading
from dataclasses import dataclass, field

from .corpus import Corpus
from .topic_model import TopicModel


@dataclass
class Session:
    # process 1 inputs
    corpus: Corpus | None = None  # documents_1 + word_embeddings_1
    # process 1 intermediate representations
    corpus_keywords: list[dict] = field(default_factory=list)
    seed_concepts: list[dict] = field(default_factory=list)
    concept_vectors: list[dict] = field(default_factory=list)
    concept_vectors_version: int = 0
    descriptor_scores: dict[str, float] = field(default_factory=dict)
    # shared state of processes 1-6
    word_positions: list[dict] = field(default_factory=list)
    word_positions_version: int = 0
    projection_method: str = "tsne"
    context_words: list[str] = field(default_factory=list)
    concept_hierarchy: dict | None = None
    concept_history: list[dict] = field(default_factory=list)  # earlier rounds of the P3/P4 loops (undo)
    weighted_keywords: dict[str, dict[str, float]] = field(default_factory=dict)
    weighted_keywords_version: int = 0
    topic_model: TopicModel | None = None
    topic_hierarchy: dict | None = None
    topic_versions: list[dict] = field(default_factory=list)  # summaries of every trained version
    guidance: float = 0.4
    # process 4
    rejected: set[str] = field(default_factory=set)
    lock: threading.RLock = field(default_factory=threading.RLock)

    def push_concepts(self, new_root: dict) -> None:
        if self.concept_hierarchy is not None:
            self.concept_history.append(copy.deepcopy(self.concept_hierarchy))
            self.concept_history = self.concept_history[-50:]
        self.concept_hierarchy = new_root


SESSION = Session()


def reset() -> Session:
    global SESSION
    SESSION = Session()
    return SESSION
