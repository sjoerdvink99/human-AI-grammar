// Process 1 up to the build: documents -> corpus_keywords -> seed_concepts -> concept_vectors -> [human modify]
import { api } from "../api";
import { el, setWorkspace, state, toast } from "../store";
import type { ConceptVector, CorpusKeyword, SeedConcept } from "../types";

interface SetupState {
  loaded: { n_documents: number; vocab_size: number; embedding_source: string; labels: string[] } | null;
  corpus_keywords: CorpusKeyword[];
  seed_concepts: SeedConcept[];
  concept_vectors: ConceptVector[]; // concept_vectors_1, edited in place into concept_vectors_2
  busy: string | null;
  error: string | null;
}

const s: SetupState = { loaded: null, corpus_keywords: [], seed_concepts: [], concept_vectors: [], busy: null, error: null };
let root: HTMLElement;
let onBuilt: () => void;

export function mountSetup(container: HTMLElement, built: () => void) {
  root = container;
  onBuilt = built;
  render();
}

async function run(label: string, fn: () => Promise<void>) {
  s.busy = label;
  s.error = null;
  render();
  try {
    await fn();
  } catch (e) {
    s.error = (e as Error).message;
  } finally {
    s.busy = null;
    render();
  }
}

// ---- upload parsing -----------------------------------------------------------------
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cur); rows.push(row); row = []; cur = "";
    } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

export function textsFromFile(name: string, content: string): string[] {
  if (name.endsWith(".json")) {
    const data = JSON.parse(content);
    const arr: unknown[] = Array.isArray(data) ? data : data.documents ?? [];
    return arr.map((d) => (typeof d === "string" ? d : String((d as Record<string, unknown>).text ?? ""))).filter(Boolean);
  }
  if (name.endsWith(".csv")) {
    const rows = parseCsv(content);
    const header = rows[0].map((h) => h.trim().toLowerCase());
    const col = Math.max(0, header.indexOf("text"));
    return rows.slice(1).map((r) => r[col] ?? "").filter(Boolean);
  }
  const blocks = content.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  return blocks.length >= 30 ? blocks : content.split("\n").map((l) => l.trim()).filter(Boolean);
}

// ---- steps ----------------------------------------------------------------------------
async function loadCorpus(source: "20news" | "upload", maxDocs: number, file?: File) {
  await run(source === "20news" ? "Loading 20 Newsgroups and GloVe embeddings…" : "Reading your documents…", async () => {
    let texts: string[] | undefined;
    if (source === "upload") {
      if (!file) throw new Error("Choose a file first");
      texts = textsFromFile(file.name.toLowerCase(), await file.text());
    }
    s.loaded = await api.load(source, texts, maxDocs);
    s.seed_concepts = [];
    s.concept_vectors = [];
    s.corpus_keywords = (await api.keywords()).corpus_keywords; // tool_1 extract
  });
}

async function seed(n: number) {
  await run("The model is reading the corpus keywords and proposing concepts… (usually 15–60 s)", async () => {
    s.seed_concepts = (await api.seedConcepts(n)).seed_concepts; // model_1 extract
    s.concept_vectors = [];
  });
}

async function expand(per: number) {
  await run("Expanding concepts with word embeddings…", async () => {
    s.concept_vectors = (await api.expand(per)).concept_vectors; // tool_2 expand
  });
}

let revectorTimer: number | undefined;
function scheduleRevector() {
  clearTimeout(revectorTimer);
  revectorTimer = window.setTimeout(async () => {
    try {
      const fresh = (await api.revector(s.concept_vectors)).concept_vectors;
      s.concept_vectors = fresh;
      render();
    } catch (e) { toast((e as Error).message, true); }
  }, 300);
}

async function build() {
  await run("Scoring descriptors, projecting words, building the hierarchy and training the topic model…", async () => {
    const ws = await api.build(s.concept_vectors.filter((c) => c.words.length)); // human modify committed -> rest of P1
    setWorkspace(ws);
    onBuilt();
  });
}

// ---- rendering --------------------------------------------------------------------------
function section(n: number, title: string, enabled: boolean, done: boolean): HTMLElement {
  const sec = el("section", { class: `step ${enabled ? "" : "disabled"} ${done ? "done" : ""}` });
  const h = el("h2");
  h.append(el("span", { class: "num" }, String(n)), document.createTextNode(title));
  sec.append(h);
  return sec;
}

function render() {
  root.innerHTML = "";
  const wrap = el("div", { class: "setup" });
  root.append(wrap);

  if (s.busy) wrap.append(el("div", { class: "banner busy" }, s.busy));
  if (s.error) {
    const b = el("div", { class: "banner error" }, s.error);
    wrap.append(b);
  }

  // 1. documents + embeddings
  const s1 = section(1, "Documents and word embeddings", true, !!s.loaded);
  const form = el("div", { class: "row" });
  const src = el("select");
  src.append(new Option("20 Newsgroups (8 categories)", "20news"), new Option("Upload .txt / .csv / .json", "upload"));
  const file = el("input", { type: "file", accept: ".txt,.csv,.json" });
  file.style.display = "none";
  src.onchange = () => { file.style.display = src.value === "upload" ? "" : "none"; };
  const max = el("input", { type: "number", value: "2000", min: "50", max: "10000", step: "50", title: "maximum documents" });
  const go = el("button", { class: "primary" }, s.loaded ? "Reload" : "Load corpus");
  go.disabled = !!s.busy;
  go.onclick = () => loadCorpus(src.value as "20news" | "upload", Number(max.value), file.files?.[0]);
  form.append(src, file, el("label", {}, "max docs"), max, go);
  s1.append(form);
  if (s.loaded) {
    s1.append(el("p", { class: "muted" },
      `${s.loaded.n_documents} documents · ${s.loaded.vocab_size} words · embeddings: ${s.loaded.embedding_source}` +
      (s.loaded.labels.length ? ` · categories: ${s.loaded.labels.join(", ")}` : "")));
  }
  wrap.append(s1);

  // 2. corpus keywords
  const s2 = section(2, "Corpus keywords", !!s.loaded, s.corpus_keywords.length > 0);
  if (s.corpus_keywords.length) {
    const cloud = el("div", { class: "cloud" });
    for (const k of s.corpus_keywords) {
      const chip = el("span", { class: "kw", title: `TF-IDF ${k.score} · in ${k.df} docs` }, k.word);
      chip.style.fontSize = `${11 + 9 * Math.sqrt(k.score)}px`;
      cloud.append(chip);
    }
    s2.append(cloud);
  }
  wrap.append(s2);

  // 3. seed concepts (model_1 extract)
  const s3 = section(3, "Seed concepts proposed by the model", s.corpus_keywords.length > 0, s.seed_concepts.length > 0);
  const r3 = el("div", { class: "row" });
  const nC = el("input", { type: "number", value: "8", min: "2", max: "15" });
  const ask = el("button", { class: "primary" }, s.seed_concepts.length ? "Regenerate" : "Ask the model");
  ask.disabled = !!s.busy || !s.corpus_keywords.length;
  ask.onclick = () => seed(Number(nC.value));
  r3.append(el("label", {}, "concepts"), nC, ask);
  s3.append(r3);
  if (s.seed_concepts.length) {
    const grid = el("div", { class: "seed-grid" });
    for (const c of s.seed_concepts) {
      const card = el("div", { class: "seed" });
      card.append(el("strong", {}, c.name), el("div", { class: "muted small" }, c.description), el("div", { class: "small" }, c.seed_words.join(", ")));
      grid.append(card);
    }
    s3.append(grid);
  }
  wrap.append(s3);

  // 4. expand
  const s4 = section(4, "Expand concepts with word embeddings", s.seed_concepts.length > 0, s.concept_vectors.length > 0);
  const r4 = el("div", { class: "row" });
  const per = el("input", { type: "number", value: "10", min: "0", max: "40" });
  const ex = el("button", { class: "primary" }, s.concept_vectors.length ? "Expand again (discards edits)" : "Expand");
  ex.disabled = !!s.busy || !s.seed_concepts.length;
  ex.onclick = () => expand(Number(per.value));
  r4.append(el("label", {}, "neighbours per concept"), per, ex);
  s4.append(r4);
  wrap.append(s4);

  // 5. human modify
  const s5 = section(5, "Refine the concepts", s.concept_vectors.length > 0, false);
  if (s.concept_vectors.length) {
    s5.append(el("p", { class: "muted small" }, "Rename concepts, remove words that do not belong, add missing words. Bars show similarity to the concept centre; bold words are the model's seeds."));
    const grid = el("div", { class: "concept-grid" });
    s.concept_vectors.forEach((c, ci) => grid.append(conceptCard(c, ci)));
    const add = el("button", { class: "ghost add-concept" }, "+ Add concept");
    add.onclick = () => {
      s.concept_vectors.push({ id: `c_new${Date.now()}`, name: "New concept", description: "", words: [] });
      render();
    };
    grid.append(add);
    s5.append(grid);
    const b = el("button", { class: "primary big" }, "Build concept hierarchy and train topic model →");
    b.disabled = !!s.busy || s.concept_vectors.filter((c) => c.words.length).length < 2;
    b.onclick = build;
    s5.append(b);
  }
  wrap.append(s5);

  if (state.workspace) {
    const back = el("button", { class: "ghost" }, "Return to the workspace without rebuilding");
    back.onclick = onBuilt;
    wrap.append(back);
  }
}

function conceptCard(c: ConceptVector, ci: number): HTMLElement {
  const card = el("div", { class: "concept-card" });
  const head = el("div", { class: "row" });
  const name = el("input", { class: "name", value: c.name });
  name.onchange = () => { c.name = name.value.trim() || c.name; };
  const del = el("button", { class: "icon", title: "Delete concept" }, "×");
  del.onclick = () => { s.concept_vectors.splice(ci, 1); render(); };
  head.append(name, del);
  card.append(head);
  if (c.description) card.append(el("div", { class: "muted small" }, c.description));
  const list = el("div", { class: "words" });
  for (const [wi, w] of c.words.entries()) {
    const chip = el("span", { class: `wchip ${w.seed ? "seed" : ""}` });
    const bar = el("span", { class: "simbar" });
    bar.style.width = `${Math.max(0, w.sim) * 100}%`;
    chip.append(bar, el("span", { class: "w" }, w.word), el("span", { class: "sim" }, w.sim.toFixed(2)));
    const x = el("button", { class: "icon small", title: "Remove word" }, "×");
    x.onclick = () => { c.words.splice(wi, 1); render(); scheduleRevector(); };
    chip.append(x);
    list.append(chip);
  }
  card.append(list);
  const add = el("input", { placeholder: "add word…", list: `dl-${ci}` });
  const dl = el("datalist", { id: `dl-${ci}` });
  add.oninput = async () => {
    if (add.value.length < 2) return;
    const { words } = await api.vocab(add.value);
    dl.innerHTML = "";
    words.forEach((w) => dl.append(new Option(w, w)));
  };
  add.onkeydown = (e) => {
    if (e.key !== "Enter") return;
    const w = add.value.trim().toLowerCase();
    if (!w) return;
    if (c.words.some((x) => x.word === w)) { toast(`“${w}” is already in this concept`); return; }
    c.words.push({ word: w, sim: 0 });
    render();
    scheduleRevector(); // the backend drops words that are not in the vocabulary
  };
  card.append(add, dl);
  return card;
}
