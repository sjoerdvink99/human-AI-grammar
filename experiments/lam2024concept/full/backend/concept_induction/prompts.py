"""One prompt (system + user template + output schema) per model operation."""
from __future__ import annotations

# ---------- model_1 extract: quotes ----------
EXTRACT_SYSTEM = (
    "You are model_1, a careful reading assistant used for qualitative text analysis. "
    "You extract short verbatim quotations from documents. Quotes must be copied exactly, "
    "character for character, from the document text. Never paraphrase inside a quote."
)

EXTRACT_PROMPT = """For each document below, extract up to {n} verbatim quotes (each a sentence or clause, at most 40 words) that carry the most important ideas, claims, opinions or experiences in the document.{seed_clause}
If a document has nothing relevant, return an empty list for it.

Documents (JSON):
{docs}

Return one entry per document id."""

EXTRACT_SCHEMA = {
    "type": "object",
    "properties": {
        "results": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "quotes": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["id", "quotes"],
            },
        }
    },
    "required": ["results"],
}

# ---------- model_1 generate: bullets ----------
BULLET_SYSTEM = (
    "You are model_1, a qualitative-analysis assistant. You summarise quoted excerpts into "
    "short, general, high-level bullet points that could be compared across many documents."
)

BULLET_PROMPT = """For each document below, write up to {n} bullet points that summarise the key ideas in its quotes.
Each bullet must be 5-15 words, phrased generally enough to recur in other documents (avoid names and one-off details).{seed_clause}

Quotes per document (JSON):
{docs}

Return one entry per document id."""

BULLET_SCHEMA = {
    "type": "object",
    "properties": {
        "results": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "bullets": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["id", "bullets"],
            },
        }
    },
    "required": ["results"],
}

# ---------- model_2 generate: concept synthesis ----------
SYNTH_SYSTEM = (
    "You are model_2, an expert qualitative researcher. Given a group of related bullet points "
    "drawn from many documents, you name the high-level concept they share and write an explicit, "
    "testable inclusion criterion: a yes/no question someone could apply to any single document."
)

SYNTH_PROMPT = """Here is a group of related bullet points (each with an id) summarised from different documents:
{bullets}
{seed_clause}{existing_clause}
Propose {k} concept(s) that capture what these bullets have in common. For each concept give:
- name: 2-6 words
- criteria: one yes/no question beginning with "Does the text ..." that decides whether a document contains the concept
- example_ids: ids of 1-4 bullets above that best represent the concept

Prefer concepts that are specific and meaningful over generic ones (avoid e.g. "Positive feedback")."""

SYNTH_SCHEMA = {
    "type": "object",
    "properties": {
        "concepts": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "name": {"type": "string"},
                    "criteria": {"type": "string"},
                    "example_ids": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["name", "criteria", "example_ids"],
            },
        }
    },
    "required": ["concepts"],
}

# ---------- model_1 evaluate: scoring ----------
SCORE_SYSTEM = (
    "You are model_1, a strict annotator. You judge whether each document meets a concept's "
    "inclusion criterion. Base every judgment only on the document text."
)

SCORE_PROMPT = """Concept: {name}
Inclusion criterion: {criteria}

For each document below decide how well it meets the criterion and answer with:
- score: 1.0 (clearly yes), 0.75 (likely yes), 0.5 (unclear / partially), 0.25 (likely no), 0.0 (clearly no)
- rationale: one sentence explaining the score
- quote: the most relevant verbatim excerpt from the document (empty string if none)

Documents (JSON):
{docs}

Return one entry per document id."""

SCORE_SCHEMA = {
    "type": "object",
    "properties": {
        "results": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "id": {"type": "string"},
                    "rationale": {"type": "string"},
                    "quote": {"type": "string"},
                    "score": {"type": "number", "enum": [0, 0.25, 0.5, 0.75, 1]},
                },
                "required": ["id", "rationale", "quote", "score"],
            },
        }
    },
    "required": ["results"],
}

# ---------- model_4 compose / decompose: merge and split ----------
REFINE_SYSTEM = (
    "You are model_4, an expert qualitative researcher who restructures concept sets. "
    "Every concept has a short name and a yes/no inclusion criterion beginning with \"Does the text ...\"."
)

MERGE_PROMPT = """Merge the following related concepts into ONE concept that covers all of them.
{concepts}

Return a name (2-6 words) and one inclusion criterion question that a document would satisfy if it matches any of the merged concepts."""

MERGE_SCHEMA = {
    "type": "object",
    "properties": {"name": {"type": "string"}, "criteria": {"type": "string"}},
    "required": ["name", "criteria"],
}

SPLIT_PROMPT = """The following concept is too broad:
{concept}
{examples_clause}
Split it into {k} more specific, non-overlapping subconcepts. For each give a name (2-6 words) and one inclusion criterion question."""

SPLIT_SCHEMA = {
    "type": "object",
    "properties": {
        "subconcepts": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"name": {"type": "string"}, "criteria": {"type": "string"}},
                "required": ["name", "criteria"],
            },
        }
    },
    "required": ["subconcepts"],
}


def seed_clause(seed: str) -> str:
    seed = (seed or "").strip()
    return f"\nFocus only on content related to: \"{seed}\"." if seed else ""
