import { useState } from 'react';
import type { ConceptVector, WorkspaceView } from '../../../shared/types';
import { api, type CorpusInput } from '../api';

interface Props {
  canClose: boolean;
  onClose: () => void;
  onBuilt: (v: WorkspaceView) => void;
  withProgress: <T>(fn: () => Promise<T>) => Promise<T | undefined>;
}

type Doc = { title?: string; text: string };

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

async function readFiles(files: FileList): Promise<Doc[]> {
  const docs: Doc[] = [];
  for (const f of Array.from(files)) {
    const text = await f.text();
    if (f.name.endsWith('.json')) {
      const data = JSON.parse(text);
      for (const d of Array.isArray(data) ? data : data.documents ?? []) {
        if (typeof d === 'string') docs.push({ text: d });
        else if (d?.text) docs.push({ title: d.title, text: String(d.text) });
      }
    } else if (f.name.endsWith('.csv')) {
      const [header, ...rows] = parseCsv(text);
      const ti = header.findIndex((h) => /^(text|body|content|abstract)$/i.test(h.trim()));
      const hi = header.findIndex((h) => /^(title|name|headline)$/i.test(h.trim()));
      if (ti < 0) throw new Error(`${f.name}: needs a "text" column`);
      for (const r of rows) if (r[ti]) docs.push({ title: hi >= 0 ? r[hi] : undefined, text: r[ti] });
    } else {
      const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 40);
      if (files.length === 1 && paras.length >= 5) paras.forEach((p) => docs.push({ text: p }));
      else docs.push({ title: f.name.replace(/\.[^.]+$/, ''), text });
    }
  }
  return docs;
}

export default function InitWizard({ canClose, onClose, onBuilt, withProgress }: Props) {
  const [source, setSource] = useState<'sample' | 'upload'>('sample');
  const [uploaded, setUploaded] = useState<Doc[]>([]);
  const [uploadName, setUploadName] = useState('');
  const [k, setK] = useState(8);
  const [concepts, setConcepts] = useState<ConceptVector[] | null>(null);
  const [vocabulary, setVocabulary] = useState<string[]>([]);
  const [embeddingSource, setEmbeddingSource] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<number, string>>({});

  const extract = async () => {
    const corpus: CorpusInput = source === 'sample' ? 'sample' : { name: uploadName, docs: uploaded };
    const r = await withProgress(() => api.extract(corpus, k));
    if (r) {
      setConcepts(r.conceptVectors);
      setVocabulary(r.vocabulary);
      setEmbeddingSource(r.embeddingSource);
    }
  };

  const build = async () => {
    if (!concepts) return;
    const v = await withProgress(() => api.build(concepts));
    if (v) onBuilt(v);
  };

  // human modify on concept_vectors
  const update = (i: number, fn: (c: ConceptVector) => ConceptVector) =>
    setConcepts((cs) => cs!.map((c, j) => (j === i ? fn(c) : c)));
  const used = new Set(concepts?.flatMap((c) => c.words.map((w) => w.word)) ?? []);
  const addWord = (i: number) => {
    const w = (drafts[i] ?? '').trim().toLowerCase();
    if (!w) return;
    if (used.has(w)) {
      setFileError(`“${w}” is already in a concept.`);
      return;
    }
    update(i, (c) => ({ ...c, words: [...c.words, { word: w, sim: 1 }] }));
    setDrafts((d) => ({ ...d, [i]: '' }));
    setFileError(null);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal wizard">
        <div className="modal-head">
          <h2>{concepts ? '2 · Review the extracted concepts' : '1 · Choose a corpus'}</h2>
          {canClose && (
            <button className="ghost" onClick={onClose}>
              Close
            </button>
          )}
        </div>

        {!concepts && (
          <div className="wizard-body">
            <label className="radio">
              <input type="radio" checked={source === 'sample'} onChange={() => setSource('sample')} />
              Bundled sample corpus (120 short news briefs)
            </label>
            <label className="radio">
              <input type="radio" checked={source === 'upload'} onChange={() => setSource('upload')} />
              Upload documents (.txt files, a .json array of {'{title, text}'}, or a .csv with a <code>text</code> column)
            </label>
            {source === 'upload' && (
              <div className="upload">
                <input
                  type="file"
                  multiple
                  accept=".txt,.json,.csv"
                  onChange={async (e) => {
                    if (!e.target.files?.length) return;
                    try {
                      setFileError(null);
                      const docs = await readFiles(e.target.files);
                      setUploaded(docs);
                      setUploadName(e.target.files[0].name.replace(/\.[^.]+$/, ''));
                    } catch (err) {
                      setFileError((err as Error).message);
                    }
                  }}
                />
                <span className="muted">{uploaded.length} documents loaded</span>
              </div>
            )}
            <label className="field">
              Number of concepts to extract: <strong>{k}</strong>
              <input type="range" min={3} max={14} value={k} onChange={(e) => setK(Number(e.target.value))} />
            </label>
            {fileError && <div className="error-inline">{fileError}</div>}
            <div className="wizard-foot">
              <span className="muted">Extracts keywords, asks the model for seed concepts, and expands them with word embeddings.</span>
              <button className="primary" disabled={source === 'upload' && uploaded.length < 5} onClick={extract}>
                Extract seed concepts
              </button>
            </div>
          </div>
        )}

        {concepts && (
          <div className="wizard-body">
            <p className="muted">
              Seed words (bold) came from the model; other words were added by embedding similarity ({embeddingSource}). Rename concepts,
              remove or add words, or add and delete concepts before building the workspace.
            </p>
            <datalist id="vocab">
              {vocabulary.filter((w) => !used.has(w)).map((w) => (
                <option key={w} value={w} />
              ))}
            </datalist>
            <div className="concept-cards">
              {concepts.map((c, i) => (
                <div className="concept-card" key={i}>
                  <div className="concept-card-head">
                    <input value={c.name} onChange={(e) => update(i, (x) => ({ ...x, name: e.target.value }))} aria-label="Concept name" />
                    <button className="icon" title="Delete concept" onClick={() => setConcepts((cs) => cs!.filter((_, j) => j !== i))}>
                      ✕
                    </button>
                  </div>
                  <div className="chips">
                    {c.words.map((w) => (
                      <span key={w.word} className={`chip ${c.seeds.includes(w.word) ? 'seed' : ''}`} title={`similarity ${w.sim.toFixed(2)}`}>
                        {w.word}
                        <button onClick={() => update(i, (x) => ({ ...x, words: x.words.filter((y) => y.word !== w.word) }))} aria-label={`remove ${w.word}`}>
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="add-word">
                    <input
                      list="vocab"
                      placeholder="add word…"
                      value={drafts[i] ?? ''}
                      onChange={(e) => setDrafts((d) => ({ ...d, [i]: e.target.value }))}
                      onKeyDown={(e) => e.key === 'Enter' && addWord(i)}
                    />
                    <button onClick={() => addWord(i)}>Add</button>
                  </div>
                </div>
              ))}
              <button
                className="concept-card add-card"
                onClick={() => setConcepts((cs) => [...cs!, { name: `concept ${cs!.length + 1}`, seeds: [], words: [] }])}
              >
                + Add concept
              </button>
            </div>
            {fileError && <div className="error-inline">{fileError}</div>}
            <div className="wizard-foot">
              <button className="ghost" onClick={() => setConcepts(null)}>
                ← Back
              </button>
              <button className="primary" disabled={!concepts.some((c) => c.words.length)} onClick={build}>
                Build workspace
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
