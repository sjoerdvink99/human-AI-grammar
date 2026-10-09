"""Typed representations, named after the design's identifiers."""
from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, Field


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


class Doc(BaseModel):
    """One row of dataset_1."""
    id: str
    text: str
    meta: dict[str, str] = Field(default_factory=dict)


class Settings(BaseModel):
    """settings_1 / settings_2 (instruction record)."""
    text_col: str = "text"
    id_col: str = ""
    seed: str = ""
    quotes_per_doc: int = Field(3, ge=1, le=8)
    bullets_per_doc: int = Field(2, ge=1, le=6)
    max_examples_per_round: int = Field(60, ge=2, le=1000)
    min_cluster_size: int = Field(3, ge=2, le=50)
    max_concepts_per_round: int = Field(8, ge=1, le=30)
    score_threshold: float = Field(0.75, ge=0.0, le=1.0)
    generic_threshold: float = Field(0.5, ge=0.05, le=1.0)
    batch_size: int = Field(8, ge=1, le=40)
    parallel_calls: int = Field(6, ge=1, le=16)
    model_1: str = "haiku"   # extraction, bullet summaries, scoring
    model_2: str = "sonnet"  # concept synthesis
    model_4: str = "sonnet"  # merge / split


class Subconcept(BaseModel):
    """A contributing bullet (provenance): the summary, its doc and its source quotes."""
    doc_id: str
    text: str
    quotes: list[str] = Field(default_factory=list)


class Concept(BaseModel):
    """An element of concepts_n (artifact record)."""
    id: str = Field(default_factory=lambda: new_id("c"))
    name: str
    criteria: str
    examples: list[str] = Field(default_factory=list)
    subconcepts: list[Subconcept] = Field(default_factory=list)
    origin: Literal["induced", "custom", "merged", "split", "edited"] = "induced"
    round: int = 0
    history: list[dict] = Field(default_factory=list)


class Judgment(BaseModel):
    """An element of concept_judgments_1 (evaluation record)."""
    doc_id: str
    concept_id: str
    rationale: str
    quote: str = ""
    score: float


SliceOp = Literal["equals", "not_equals", "contains", "gt", "lt", "matches", "not_matches"]


class Filter(BaseModel):
    field: str            # metadata column name, or "concept:<id>", or "text"
    op: SliceOp
    value: str = ""


class Slice(BaseModel):
    """An element of slices_n (selection record)."""
    id: str = Field(default_factory=lambda: new_id("s"))
    name: str
    filters: list[Filter] = Field(default_factory=list)


class ConceptSpec(BaseModel):
    """custom_concept_1 / editable_concept_n / merged_concept_1 / subconcepts_1 items."""
    name: str = Field(min_length=1, max_length=120)
    criteria: str = Field(min_length=1, max_length=1000)
