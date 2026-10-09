"""Document database (SQLite, paper_corpus) and vector index (numpy) for tool_6."""
from __future__ import annotations

import json
import os
import sqlite3
from pathlib import Path

import numpy as np

DATA = Path(os.environ.get("DATA_DIR", Path(__file__).resolve().parents[2] / "data"))
DB_PATH = DATA / "corpus.db"
METHODS = ("specter", "glove")


def centered_unit(x: np.ndarray, mean: np.ndarray) -> np.ndarray:
    x = np.atleast_2d(x) - mean
    n = np.linalg.norm(x, axis=1, keepdims=True)
    return x / np.maximum(n, 1e-9)


def write_corpus(papers: list[dict], db_path: Path = DB_PATH) -> None:
    db_path.unlink(missing_ok=True)
    con = sqlite3.connect(db_path)
    con.execute(
        "CREATE TABLE papers (id INTEGER PRIMARY KEY, key TEXT, title TEXT, authors TEXT, venue TEXT,"
        " year INTEGER, doi TEXT, abstract TEXT, keywords TEXT)"
    )
    con.executemany(
        "INSERT INTO papers VALUES (?,?,?,?,?,?,?,?,?)",
        [
            (p["id"], p["key"], p["title"], json.dumps(p["authors"]), p["venue"], p["year"], p["doi"],
             p["abstract"], json.dumps(p["keywords"]))
            for p in papers
        ],
    )
    con.commit()
    con.close()


def load_papers(db_path: Path = DB_PATH) -> list[dict]:
    con = sqlite3.connect(db_path)
    con.row_factory = sqlite3.Row
    rows = con.execute("SELECT * FROM papers ORDER BY id").fetchall()
    con.close()
    return [{**dict(r), "authors": json.loads(r["authors"]), "keywords": json.loads(r["keywords"])} for r in rows]


class VectorIndex:
    """Brute-force index over one embedding method, in n-D and in its 2-D projection."""

    def __init__(self, embeddings: np.ndarray, projection: np.ndarray):
        self.raw = embeddings.astype(np.float32)
        self.mean = self.raw.mean(axis=0)
        self.unit = centered_unit(self.raw, self.mean)
        self.xy = projection.astype(np.float32)

    def query_nd(self, q: np.ndarray, k: int, exclude: set[int]) -> list[tuple[int, float]]:
        """Cosine similarity of the (mean-centred) query to every paper."""
        sims = self.unit @ centered_unit(q, self.mean)[0]
        return self._top(sims, k, exclude)

    def query_2d(self, q_xy: np.ndarray, k: int, exclude: set[int]) -> list[tuple[int, float]]:
        """Similarity 1 / (1 + euclidean distance) in the 2-D projection (unit square)."""
        d = np.linalg.norm(self.xy - q_xy, axis=1)
        return self._top(1.0 / (1.0 + d), k, exclude)

    @staticmethod
    def _top(scores: np.ndarray, k: int, exclude: set[int]) -> list[tuple[int, float]]:
        order = np.argsort(-scores)
        out = [(int(i), float(scores[i])) for i in order if int(i) not in exclude]
        return out[:k]


def load_indexes(data: Path = DATA) -> dict[str, VectorIndex]:
    return {
        m: VectorIndex(np.load(data / f"{m}_embeddings.npy"), np.load(data / f"{m}_projection.npy"))
        for m in METHODS
    }
