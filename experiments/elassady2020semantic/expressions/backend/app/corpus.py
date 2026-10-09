"""documents_1 and word_embeddings_1: the inputs of process 1."""
from __future__ import annotations

import gzip
import hashlib
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from scipy import sparse
from sklearn.feature_extraction.text import CountVectorizer, TfidfTransformer
from sklearn.preprocessing import normalize

DATA_DIR = Path(__file__).resolve().parents[2] / "data"
GLOVE_GZ = DATA_DIR / "glove-wiki-gigaword-50.gz"
GLOVE_URL = "https://github.com/RaRe-Technologies/gensim-data/releases/download/glove-wiki-gigaword-50/glove-wiki-gigaword-50.gz"

DEFAULT_CATEGORIES = [
    "comp.graphics",
    "rec.autos",
    "rec.sport.hockey",
    "sci.med",
    "sci.space",
    "soc.religion.christian",
    "talk.politics.guns",
    "misc.forsale",
]


@dataclass
class Corpus:
    documents: list[dict]  # documents_1: [{id, text, label}]
    vocab: list[str]
    word_index: dict[str, int]
    counts: sparse.csr_matrix  # docs x vocab
    tfidf: sparse.csr_matrix  # docs x vocab, rows l2-normalised
    embeddings: np.ndarray  # word_embeddings_1: vocab x dim, rows l2-normalised
    embedding_source: str
    df: np.ndarray = field(default_factory=lambda: np.zeros(0))

    def vec(self, word: str) -> np.ndarray:
        return self.embeddings[self.word_index[word]]

    def has(self, word: str) -> bool:
        return word in self.word_index


def load_20newsgroups(max_docs: int = 2000, categories: list[str] | None = None) -> list[dict]:
    from sklearn.datasets import fetch_20newsgroups

    data = fetch_20newsgroups(
        subset="train",
        categories=categories or DEFAULT_CATEGORIES,
        remove=("headers", "footers", "quotes"),
        data_home=str(DATA_DIR / "sk"),
        random_state=0,
        shuffle=True,
    )
    docs = []
    for text, target in zip(data.data, data.target):
        text = text.strip()
        if len(text.split()) < 25:
            continue
        docs.append({"id": len(docs), "text": text[:4000], "label": data.target_names[target]})
        if len(docs) >= max_docs:
            break
    return docs


def _load_glove(words: set[str]) -> dict[str, np.ndarray]:
    if not GLOVE_GZ.exists():
        import urllib.request

        DATA_DIR.mkdir(exist_ok=True)
        urllib.request.urlretrieve(GLOVE_URL, GLOVE_GZ)
    found: dict[str, np.ndarray] = {}
    with gzip.open(GLOVE_GZ, "rt", encoding="utf8") as f:
        f.readline()  # header "400000 50"
        for line in f:
            w, rest = line.split(" ", 1)
            if w in words:
                found[w] = np.array(rest.split(), dtype=np.float32)
    return found


def _ppmi_svd(counts: sparse.csr_matrix, dim: int = 50) -> np.ndarray:
    """Fallback embeddings from document co-occurrence when GloVe is unavailable."""
    from sklearn.decomposition import TruncatedSVD

    b = (counts > 0).astype(np.float32)
    co = (b.T @ b).toarray()
    total = co.sum()
    row = co.sum(1, keepdims=True)
    with np.errstate(divide="ignore", invalid="ignore"):
        pmi = np.log((co * total) / (row @ row.T))
    ppmi = np.nan_to_num(np.maximum(pmi, 0), posinf=0)
    return TruncatedSVD(n_components=min(dim, ppmi.shape[0] - 1), random_state=0).fit_transform(ppmi)


def build_corpus(documents: list[dict]) -> Corpus:
    n = len(documents)
    vectorizer = CountVectorizer(
        stop_words="english",
        token_pattern=r"(?u)\b[a-zA-Z][a-zA-Z]{2,}\b",
        min_df=3 if n < 500 else 5,
        max_df=0.4,
        max_features=6000,
    )
    counts = vectorizer.fit_transform([d["text"] for d in documents]).tocsr()
    vocab = list(vectorizer.get_feature_names_out())

    cache = DATA_DIR / f"emb-{hashlib.md5(' '.join(vocab).encode()).hexdigest()[:12]}.npz"
    source = "GloVe wiki-gigaword 50d"
    try:
        if cache.exists():
            z = np.load(cache, allow_pickle=False)
            vec_words, vecs = list(z["words"]), z["vecs"]
        else:
            glove = _load_glove(set(vocab))
            vec_words = [w for w in vocab if w in glove]
            vecs = np.stack([glove[w] for w in vec_words])
            np.savez(cache, words=np.array(vec_words), vecs=vecs)
        word_set = set(vec_words)
        keep = [i for i, w in enumerate(vocab) if w in word_set]
        lookup = dict(zip(vec_words, vecs))
        vocab = [vocab[i] for i in keep]
        counts = counts[:, keep]
        emb = np.stack([lookup[w] for w in vocab])
    except Exception:  # offline: derive embeddings from the corpus itself
        source = "PPMI-SVD on corpus (GloVe unavailable)"
        emb = _ppmi_svd(counts)

    emb = normalize(emb.astype(np.float32))
    tfidf = normalize(TfidfTransformer(sublinear_tf=True).fit_transform(counts)).tocsr()
    df = np.asarray((counts > 0).sum(0)).ravel()
    return Corpus(
        documents=documents,
        vocab=vocab,
        word_index={w: i for i, w in enumerate(vocab)},
        counts=counts,
        tfidf=tfidf,
        embeddings=emb,
        embedding_source=source,
        df=df,
    )


def documents_from_texts(texts: list[str]) -> list[dict]:
    docs = []
    for t in texts:
        t = (t or "").strip()
        if len(t.split()) >= 5:
            docs.append({"id": len(docs), "text": t[:6000], "label": None})
    return docs
