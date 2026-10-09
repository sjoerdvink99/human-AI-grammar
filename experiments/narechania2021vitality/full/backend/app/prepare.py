"""Process 1 — Prepare literature corpus.

    (dblp_records_1) -> [tool_1 select] -> (venue_records_1) -> [tool_2 extract]
    -> (augmented_records_1) -> [tool_3 modify] -> (paper_corpus_1)
    -> [model_1 translate] -> + (specter_embeddings_1)*
    -> [model_2 translate] -> + (glove_embeddings_1)*
    -> [tool_4 translate] -> + (specter_projection_1)* + (glove_projection_1)*

Run:  uv run python -m app.prepare            (fetch + full pipeline)
      uv run python -m app.prepare --dblp-xml dblp.xml.gz   (use a dblp dump)
Each stage writes its output to data/ and is skipped when that file exists
(use --force STAGE to redo a stage).
"""
from __future__ import annotations

import argparse
import gzip
import html
import json
import re
import time
from pathlib import Path
from typing import Iterable, Iterator

import httpx
import numpy as np

from . import embed, store

DATA = store.DATA
OPENALEX = "https://api.openalex.org"

# Venues the corpus is filtered to (tool_1). Names as they appear in dblp / OpenAlex.
VENUES = {
    "IEEE Trans. Vis. Comput. Graph.": ["IEEE Transactions on Visualization and Computer Graphics"],
    "Comput. Graph. Forum": ["Computer Graphics Forum"],
}
YEARS = range(2020, 2024)
PER_VENUE_YEAR = 40


def log(msg: str) -> None:
    print(msg, flush=True)


def write_jsonl(path: Path, rows: Iterable[dict]) -> int:
    n = 0
    with path.open("w") as f:
        for r in rows:
            f.write(json.dumps(r) + "\n")
            n += 1
    return n


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.open()]


# ------------------------------------------------------------- dblp_records_1

def dblp_records_from_xml(path: Path) -> Iterator[dict]:
    """Stream article / inproceedings records from a dblp XML dump."""
    from xml.etree.ElementTree import iterparse  # dblp needs its DTD for entities; we ignore them

    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rb") as f:
        parser = iterparse(f, events=("end",))
        for _, el in parser:
            if el.tag in ("article", "inproceedings"):
                ee = [e.text or "" for e in el.findall("ee")]
                doi = next((e.split("doi.org/")[1] for e in ee if "doi.org/" in e), None)
                yield {
                    "key": el.get("key"),
                    "title": "".join(el.find("title").itertext()) if el.find("title") is not None else "",
                    "authors": [a.text for a in el.findall("author") if a.text],
                    "venue": (el.findtext("journal") or el.findtext("booktitle") or ""),
                    "year": int(el.findtext("year") or 0),
                    "doi": doi,
                }
                el.clear()


def dblp_records_from_openalex(client: httpx.Client) -> Iterator[dict]:
    """dblp-shaped listing (no abstracts) for the configured venues.

    Used because dblp's API refuses automated clients from this machine.
    """
    for dblp_name, names in VENUES.items():
        for name in names:
            r = client.get(f"{OPENALEX}/sources", params={"search": name, "select": "id,display_name"})
            r.raise_for_status()
            src = next(s for s in r.json()["results"] if s["display_name"].lower() == name.lower())
            sid = src["id"].rsplit("/", 1)[-1]
            for year in YEARS:
                r = client.get(
                    f"{OPENALEX}/works",
                    params={
                        "filter": f"primary_location.source.id:{sid},publication_year:{year}",
                        "sort": "cited_by_count:desc",
                        "per_page": PER_VENUE_YEAR * 2,
                        "select": "id,doi,title,authorships,publication_year,type",
                    },
                )
                r.raise_for_status()
                for w in r.json()["results"]:
                    yield {
                        "key": f"openalex/{w['id'].rsplit('/', 1)[-1]}",
                        "title": w.get("title") or "",
                        "authors": [a["author"]["display_name"] for a in w.get("authorships", [])],
                        "venue": dblp_name,
                        "year": w.get("publication_year"),
                        "doi": (w.get("doi") or "").replace("https://doi.org/", "") or None,
                        "type": w.get("type"),
                    }
                log(f"  listed {dblp_name} {year}")


# ------------------------------------------------------------- tool_1 select

def tool_1_select_venues(records: Iterable[dict]) -> Iterator[dict]:
    """Keep records from the selected venues and years that look like full papers."""
    per: dict[tuple[str, int], int] = {}
    skip = re.compile(r"^(preface|editorial|foreword|message from|erratum|corrections?|cover|table of contents|reviewers|ieee)\b", re.I)
    for r in records:
        if r["venue"] not in VENUES or r["year"] not in YEARS:
            continue
        if not r.get("doi") or not r["title"] or skip.search(r["title"]) or len(r["authors"]) == 0:
            continue
        if r.get("type") not in (None, "article"):
            continue
        k = (r["venue"], r["year"])
        if per.get(k, 0) >= PER_VENUE_YEAR * 2:
            continue
        per[k] = per.get(k, 0) + 1
        yield r


# ------------------------------------------------------------- tool_2 extract

def _abstract(inv: dict | None) -> str:
    if not inv:
        return ""
    pos = sorted((i, w) for w, idx in inv.items() for i in idx)
    return " ".join(w for _, w in pos)


def tool_2_extract_metadata(records: list[dict], client: httpx.Client) -> list[dict]:
    """Scrape abstracts and keywords for each DOI (OpenAlex)."""
    by_doi = {r["doi"].lower(): r for r in records}
    dois = list(by_doi)
    out: list[dict] = []
    for i in range(0, len(dois), 50):
        chunk = dois[i : i + 50]
        r = client.get(
            f"{OPENALEX}/works",
            params={
                "filter": "doi:" + "|".join(chunk),
                "per_page": 50,
                "select": "doi,abstract_inverted_index,keywords,topics",
            },
        )
        r.raise_for_status()
        for w in r.json()["results"]:
            doi = (w.get("doi") or "").replace("https://doi.org/", "").lower()
            if doi in by_doi:
                kws = [k["display_name"] for k in (w.get("keywords") or [])]
                if not kws:
                    kws = [t["display_name"] for t in (w.get("topics") or [])[:3]]
                out.append({**by_doi[doi], "abstract": _abstract(w.get("abstract_inverted_index")), "keywords": kws})
        log(f"  scraped {min(i + 50, len(dois))}/{len(dois)}")
        time.sleep(0.2)
    return out


# ------------------------------------------------------------- tool_3 modify

def _clean_text(s: str) -> str:
    s = html.unescape(s or "")
    s = re.sub(r"<[^>]+>", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"^(abstract[:.\s]+)", "", s, flags=re.I)
    return s


def tool_3_clean(records: list[dict]) -> list[dict]:
    seen: set[str] = set()
    per: dict[tuple[str, int], int] = {}
    out: list[dict] = []
    for r in records:
        title = _clean_text(r["title"]).rstrip(".")
        abstract = _clean_text(r.get("abstract", ""))
        if len(abstract.split()) < 50:
            continue
        norm = re.sub(r"[^a-z0-9]", "", title.lower())
        if norm in seen:
            continue
        k = (r["venue"], r["year"])
        if per.get(k, 0) >= PER_VENUE_YEAR:
            continue
        per[k] = per.get(k, 0) + 1
        seen.add(norm)
        keywords = sorted({_clean_text(k).lower() for k in r.get("keywords", []) if k})
        authors = [re.sub(r"\s+\d{4}$", "", _clean_text(a)) for a in r["authors"]]
        out.append(
            {
                "id": len(out),
                "key": r["key"],
                "title": title,
                "authors": authors,
                "venue": r["venue"],
                "year": int(r["year"]),
                "doi": r["doi"],
                "abstract": abstract,
                "keywords": keywords,
            }
        )
    return out


# ------------------------------------------------------------- tool_4 translate

def tool_4_project(vectors: np.ndarray, seed: int = 42) -> np.ndarray:
    import umap

    x = store.centered_unit(vectors, vectors.mean(axis=0))
    xy = umap.UMAP(n_neighbors=15, min_dist=0.1, metric="cosine", random_state=seed).fit_transform(x)
    xy = (xy - xy.min(axis=0)) / np.maximum(xy.max(axis=0) - xy.min(axis=0), 1e-9)
    return xy.astype(np.float32)


# ------------------------------------------------------------- pipeline

def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dblp-xml", type=Path, help="dblp.xml(.gz) dump to use as dblp_records")
    ap.add_argument("--force", nargs="*", default=[], help="stages to redo: records venue augmented corpus specter glove projection")
    args = ap.parse_args()
    DATA.mkdir(exist_ok=True)
    force = set(args.force)

    def need(path: Path, stage: str) -> bool:
        return stage in force or not path.exists()

    client = httpx.Client(timeout=60, headers={"User-Agent": "literature-corpus-prep/0.1"})

    p_records = DATA / "dblp_records.jsonl"
    if need(p_records, "records"):
        log("dblp_records_1")
        src = dblp_records_from_xml(args.dblp_xml) if args.dblp_xml else dblp_records_from_openalex(client)
        log(f"  {write_jsonl(p_records, src)} records")

    p_venue = DATA / "venue_records.jsonl"
    if need(p_venue, "venue"):
        log("[tool_1 select] -> venue_records_1")
        log(f"  {write_jsonl(p_venue, tool_1_select_venues(read_jsonl(p_records)))} records")

    p_aug = DATA / "augmented_records.jsonl"
    if need(p_aug, "augmented"):
        log("[tool_2 extract] -> augmented_records_1")
        log(f"  {write_jsonl(p_aug, tool_2_extract_metadata(read_jsonl(p_venue), client))} records")

    if need(store.DB_PATH, "corpus"):
        log("[tool_3 modify] -> paper_corpus_1")
        papers = tool_3_clean(read_jsonl(p_aug))
        store.write_corpus(papers)
        log(f"  {len(papers)} papers")
        force |= {"specter", "glove", "projection"}

    papers = store.load_papers()
    texts = [f"{p['title']}. {p['abstract']}" for p in papers]

    p_spec = DATA / "specter_embeddings.npy"
    if need(p_spec, "specter"):
        log("[model_1 translate] -> specter_embeddings_1")
        np.save(p_spec, embed.specter_embed([(str(p["id"]), t) for p, t in zip(papers, texts)], log=log))
        force.add("projection")

    p_glove = DATA / "glove_embeddings.npy"
    if need(p_glove, "glove"):
        log("[model_2 translate] -> glove_embeddings_1")
        vocab = embed.build_vocabulary(texts)
        log(f"  vocabulary of {len(vocab)} words")
        wv = embed.word_vectors(vocab, log=log)
        (DATA / "word_vectors.json").write_text(json.dumps({w: v.tolist() for w, v in wv.items()}))
        np.save(p_glove, embed.glove_embed(texts, wv))
        force.add("projection")

    for method in ("specter", "glove"):
        p_proj = DATA / f"{method}_projection.npy"
        if need(p_proj, "projection"):
            log(f"[tool_4 translate] -> {method}_projection_1")
            np.save(p_proj, tool_4_project(np.load(DATA / f"{method}_embeddings.npy")))
    log("done")


if __name__ == "__main__":
    main()
