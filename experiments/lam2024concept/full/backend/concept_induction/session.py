"""Session: holds all representations of one analysis and runs each process."""
from __future__ import annotations

import csv
import io
import json
import threading
from pathlib import Path
from typing import Callable

from pydantic import BaseModel, Field

from . import induction as I
from . import scoring as S
from . import workbench as W
from .refine import merge_concepts_llm, split_concept_llm
from .types import Concept, ConceptSpec, Doc, Judgment, Settings, Slice

Progress = Callable[[str], None]


class SessionState(BaseModel):
    dataset_name: str = ""
    columns: list[str] = Field(default_factory=list)
    raw_rows: list[dict[str, str]] = Field(default_factory=list)
    dataset: list[Doc] = Field(default_factory=list)                     # dataset_1
    settings: Settings = Field(default_factory=Settings)                 # settings_n
    induction_examples: list[str] | None = None                          # induction_examples_n (doc ids)
    concepts: list[Concept] = Field(default_factory=list)                # concepts_n
    quotes: dict[str, list[str]] = Field(default_factory=dict)           # quotes_1 (accumulated)
    judgments: list[Judgment] = Field(default_factory=list)              # concept_judgments_1 (+custom/edited)
    scores: dict[str, dict[str, float]] = Field(default_factory=dict)    # concept_scores_1
    matches: dict[str, dict[str, int]] = Field(default_factory=dict)     # concept_matches_n
    slices: list[Slice] = Field(default_factory=lambda: [W.all_slice()])  # slices_n
    rounds: int = 0
    last_round: dict = Field(default_factory=dict)  # diagnostics of the latest induction round


def guess_text_col(columns: list[str], rows: list[dict[str, str]]) -> str:
    for name in ("text", "comment", "review", "body", "content", "response"):
        for c in columns:
            if c.lower() == name:
                return c
    def avg(c: str) -> float:
        return sum(len(r.get(c) or "") for r in rows[:200]) / max(1, min(len(rows), 200))
    return max(columns, key=avg) if columns else "text"


class Session:
    def __init__(self, path: Path | None = None):
        self.path = path
        self.lock = threading.RLock()
        self.state = SessionState()
        if path and path.exists():
            try:
                self.state = SessionState.model_validate_json(path.read_text())
            except Exception:
                pass

    # ---------- persistence ----------
    def save(self) -> None:
        if self.path:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(self.state.model_dump_json())

    # ---------- process 1: human specify (dataset + settings), tool_1 select ----------
    def load_csv(self, name: str, content: str) -> None:
        reader = csv.DictReader(io.StringIO(content))
        rows = [{k: (v or "") for k, v in r.items() if k is not None} for r in reader]
        if not rows:
            raise ValueError("CSV has no rows")
        cols = list(reader.fieldnames or [])
        with self.lock:
            s = Settings(**{**self.state.settings.model_dump(),
                            "text_col": guess_text_col(cols, rows),
                            "id_col": next((c for c in cols if c.lower() in ("id", "doc_id")), "")})
            self.state = SessionState(dataset_name=name, columns=cols, raw_rows=rows, settings=s)
            self._build_dataset()
            self.save()

    def _build_dataset(self) -> None:
        s = self.state.settings
        if s.text_col not in self.state.columns:
            raise ValueError(f"text column '{s.text_col}' not in CSV")
        docs, seen = [], set()
        for i, r in enumerate(self.state.raw_rows):
            text = (r.get(s.text_col) or "").strip()
            if not text:
                continue
            did = (r.get(s.id_col) or "").strip() if s.id_col else ""
            did = did if did and did not in seen else str(i)
            seen.add(did)
            meta = {k: v for k, v in r.items() if k != s.text_col}
            docs.append(Doc(id=did, text=text, meta=meta))
        self.state.dataset = docs

    def update_settings(self, new: Settings) -> None:
        with self.lock:
            old = self.state.settings
            self.state.settings = new
            if (new.text_col, new.id_col) != (old.text_col, old.id_col) and self.state.raw_rows:
                if self.state.concepts:
                    raise ValueError("reset the analysis before changing text or id columns")
                self._build_dataset()
            if new.score_threshold != old.score_threshold:
                self.state.matches = S.assign_matches(self.state.scores, new.score_threshold)
            self.save()

    def prepare(self) -> list[Doc]:
        """tool_1 select (process 1): induction examples with an empty concept set."""
        st = self.state
        if not st.dataset:
            raise ValueError("upload a dataset first")
        st.concepts, st.judgments, st.scores, st.matches = [], [], {}, {}
        st.quotes, st.rounds, st.last_round = {}, 0, {}
        st.slices = [W.all_slice()]
        ex = I.select_induction_examples(st.dataset, [], {}, st.settings, 0)
        st.induction_examples = [d.id for d in ex]
        self.save()
        return ex

    # ---------- process 2: iterative induction and scoring ----------
    def run_induction(self, progress: Progress = lambda m: None) -> dict:
        st = self.state
        if st.induction_examples is None:
            self.prepare()
        settings = st.settings.model_copy()
        by_id = {d.id: d for d in st.dataset}
        examples = [by_id[i] for i in (st.induction_examples or []) if i in by_id]
        round_no = st.rounds + 1
        if not examples:
            raise ValueError("no uncovered examples left to analyse")

        progress(f"Round {round_no}: extracting quotes from {len(examples)} examples (model_1)")
        quotes = I.extract_quotes(examples, settings)
        progress("Summarising quotes into bullets (model_1)")
        bullets = I.summarize_bullets(quotes, settings)
        pooled = I.pool_bullets(bullets, quotes)
        if not pooled:
            raise ValueError("model produced no bullets; try a different seed or settings")
        progress(f"Embedding {len(pooled)} bullets (model_3) and clustering (HDBSCAN)")
        labels = I.embed_and_cluster(pooled, settings)
        n_clusters = len({x for x in labels if x != -1})
        progress(f"Synthesising concepts from {n_clusters} clusters (model_2)")
        proposed = I.synthesize_concepts(pooled, labels, settings, st.concepts, round_no)
        new_concepts = I.merge_concepts(st.concepts, proposed)
        added = [c for c in new_concepts if c.id not in {x.id for x in st.concepts}]
        progress(f"Scoring {len(st.dataset)} examples against {len(added)} new concepts (model_1)")
        judgments = S.score_concepts(added, st.dataset, settings)

        with self.lock:
            st.quotes.update(quotes)
            st.concepts = new_concepts
            st.judgments.extend(judgments)
            st.scores.update(S.judgments_to_scores(judgments))
            st.matches = S.assign_matches(st.scores, st.settings.score_threshold)
            st.rounds = round_no
            nxt = I.select_induction_examples(st.dataset, st.concepts, st.matches, st.settings, round_no)
            st.induction_examples = [d.id for d in nxt]
            st.last_round = {"round": round_no, "n_examples": len(examples), "n_bullets": len(pooled),
                             "n_clusters": n_clusters, "n_new_concepts": len(added),
                             "n_uncovered_next": len(nxt)}
            self.save()
        return st.last_round

    # ---------- processes 3-7: tool_3 ----------
    def prevalence(self) -> dict:
        st = self.state
        return W.compute_prevalence(st.dataset, st.concepts, st.slices, st.matches)

    def add_slice(self, sl: Slice) -> Slice:
        with self.lock:
            self.state.slices.append(sl)
            self.save()
        return sl

    def delete_slice(self, slice_id: str) -> None:
        if slice_id == W.ALL_SLICE_ID:
            raise ValueError("the 'All examples' slice cannot be removed")
        with self.lock:
            self.state.slices = [s for s in self.state.slices if s.id != slice_id]
            self.save()

    def concept(self, cid: str) -> Concept:
        for c in self.state.concepts:
            if c.id == cid:
                return c
        raise KeyError(cid)

    def slice(self, sid: str) -> Slice:
        for s in self.state.slices:
            if s.id == sid:
                return s
        raise KeyError(sid)

    def concept_detail(self, cid: str) -> dict:
        st = self.state
        return W.concept_detail(self.concept(cid), st.dataset, st.judgments, st.scores, st.matches,
                                st.slices, self.prevalence())

    def slice_detail(self, sid: str) -> dict:
        st = self.state
        return W.slice_detail(self.slice(sid), st.dataset, st.concepts, st.scores, st.matches, self.prevalence())

    # ---------- process 8: add a custom concept ----------
    def add_concept(self, spec: ConceptSpec, origin: str = "custom", progress: Progress = lambda m: None) -> Concept:
        st = self.state
        if not st.dataset:
            raise ValueError("upload a dataset first")
        c = Concept(name=spec.name, criteria=spec.criteria, origin=origin, round=st.rounds)  # custom_concept_1
        progress(f"Scoring {len(st.dataset)} examples against '{c.name}' (model_1)")
        judgments = S.score_concepts([c], st.dataset, st.settings)                       # custom_concept_judgments_1
        with self.lock:
            st.judgments.extend(judgments)
            st.scores.update(S.judgments_to_scores(judgments))                         # custom_concept_scores_1
            st.matches.update(S.assign_matches({c.id: st.scores[c.id]}, st.settings.score_threshold))
            st.concepts = [*st.concepts, c]                                            # concepts_3
            self.save()
        return c

    # ---------- process 9: edit and rescore ----------
    def edit_concept(self, cid: str, spec: ConceptSpec, progress: Progress = lambda m: None) -> Concept:
        st = self.state
        old = self.concept(cid)                                                         # editable_concept_1
        edited = old.model_copy(deep=True)
        edited.history.append({"name": old.name, "criteria": old.criteria,
                               "n_matches": sum(st.matches.get(cid, {}).values())})
        edited.name, edited.criteria = spec.name, spec.criteria                        # editable_concept_2
        edited.origin = "edited"
        progress(f"Rescoring {len(st.dataset)} examples against '{edited.name}' (model_1)")
        judgments = S.score_concepts([edited], st.dataset, st.settings)
        with self.lock:
            st.judgments = [j for j in st.judgments if j.concept_id != cid] + judgments
            st.scores[cid] = S.judgments_to_scores(judgments).get(cid, {})
            st.matches[cid] = S.assign_matches({cid: st.scores[cid]}, st.settings.score_threshold)[cid]
            st.concepts = [edited if c.id == cid else c for c in st.concepts]
            self.save()
        return edited

    def delete_concept(self, cid: str) -> None:
        with self.lock:
            st = self.state
            st.concepts = [c for c in st.concepts if c.id != cid]
            st.judgments = [j for j in st.judgments if j.concept_id != cid]
            st.scores.pop(cid, None)
            st.matches.pop(cid, None)
            for sl in st.slices:
                sl.filters = [f for f in sl.filters if f.field != f"concept:{cid}"]
            self.save()

    # ---------- processes 10, 11: merge / split ----------
    def merge(self, ids: list[str]) -> ConceptSpec:
        return merge_concepts_llm([self.concept(i) for i in ids], self.state.settings)

    def split(self, cid: str) -> list[ConceptSpec]:
        return split_concept_llm(self.concept(cid), self.state.settings)

    # ---------- process 12: threshold ----------
    def set_threshold(self, t: float) -> None:
        with self.lock:
            st = self.state
            st.settings = st.settings.model_copy(update={"score_threshold": t})       # settings_2
            st.matches = S.assign_matches(st.scores, t)                                # concept_matches_2
            if st.concepts:
                nxt = I.select_induction_examples(st.dataset, st.concepts, st.matches, st.settings, st.rounds)
                st.induction_examples = [d.id for d in nxt]
            self.save()

    # ---------- export ----------
    def export(self) -> str:
        st = self.state
        return json.dumps({"concepts": [c.model_dump() for c in st.concepts],
                           "scores": st.scores, "matches": st.matches,
                           "judgments": [j.model_dump() for j in st.judgments]}, indent=1)
