import { useEffect, useMemo } from 'react';
import { runNode } from '../run';
import { upstream, useApp } from '../store';
import { composeFlow, flowDocuments } from '../tools/flow';
import { parseCorpus } from '../tools/csv';
import { highlightRegex } from '../tools/match';
import { filterByThreshold } from '../tools/select';
import type {
  CategorizeOutput,
  CategorizeSettings,
  Corpus,
  EmbedOutput,
  EmbeddingSettings,
  FlowExtent,
  FlowOutput,
  KeywordOutput,
  KeywordSettings,
  MapOutput,
  MapSettings,
  RefineOutput,
  RefineSettings,
  SearchOutput,
  SearchSettings,
  ThresholdOutput,
  ThresholdSettings,
} from '../types';
import { CategoryBadge, CategoryList } from '../views/CategoryList';
import { DocTable } from '../views/DocTable';
import { Sankey } from '../views/Sankey';
import { Scatter } from '../views/Scatter';
import { ThresholdChart } from '../views/ThresholdChart';
import { Field, KSelect, RunBar, ScoreBar, Section, VectorBars } from './common';

interface P<S> {
  id: string;
  settings: S;
  corpus: Corpus | null;
}
const useUpdate = (id: string) => {
  const update = useApp((s) => s.updateSettings);
  return (patch: Record<string, unknown>) => update(id, patch);
};
const useOut = <T,>(id: string | undefined) => useApp((s) => (id ? (s.outputs[id] as T | undefined) : undefined));

// ---------------- corpus_1 ----------------
export function CorpusPanel({ corpus }: { corpus: Corpus | null }) {
  const setCorpus = useApp((s) => s.setCorpus);
  const load = async (name: string, text: string) => {
    try {
      setCorpus(parseCorpus(name, text));
    } catch (e) {
      alert((e as Error).message);
    }
  };
  return (
    <>
      <Section title="Load corpus (CSV with a header row)">
        <div className="row">
          <input type="file" accept=".csv,text/csv" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) load(f.name, await f.text());
          }} />
          <button onClick={async () => load('sample-corpus.csv', await (await fetch('/sample-corpus.csv')).text())}>
            Use sample corpus
          </button>
        </div>
      </Section>
      {corpus && (
        <>
          <Section title={`${corpus.name} · ${corpus.rows.length} rows`}>
            <Field label="ID column">
              <select value={corpus.idColumn} onChange={(e) => setCorpus({ ...corpus, idColumn: e.target.value })}>
                <option value="">(row number)</option>
                {corpus.columns.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Text columns (what models read)">
              <div className="chips">
                {corpus.columns.map((c) => (
                  <label key={c} className="chip">
                    <input type="checkbox" checked={corpus.textColumns.includes(c)} onChange={(e) => {
                      const textColumns = e.target.checked ? [...corpus.textColumns, c] : corpus.textColumns.filter((x) => x !== c);
                      if (textColumns.length) setCorpus({ ...corpus, textColumns: corpus.columns.filter((x) => textColumns.includes(x)) });
                    }} />
                    {c}
                  </label>
                ))}
              </div>
            </Field>
            <p className="muted small-text">Changing the corpus or its columns clears all node results.</p>
          </Section>
          <DocTable corpus={corpus} rows={corpus.rows.map((_, i) => i)} title="Corpus" maxRows={100} />
        </>
      )}
    </>
  );
}

// ---------------- P1 embed ----------------
export function EmbedPanel({ id, settings: s }: P<EmbeddingSettings>) {
  const update = useUpdate(id);
  const out = useOut<EmbedOutput>(id);
  const mean = useMemo(
    () => out && out.axes.map((_, a) => out.vectors.reduce((sum, v) => sum + v[a], 0) / out.vectors.length),
    [out],
  );
  return (
    <>
      <Section title="Embedding settings (embedding_settings)">
        <Field label="Concept axes — one per line" hint="model_1 scores every document 0–9 on each axis; the normalised scores are its embedding.">
          <textarea rows={10} value={s.axes.join('\n')} onChange={(e) => update({ axes: e.target.value.split('\n') })} />
        </Field>
        <Field label="Documents per model call">
          <input type="number" min={1} max={50} value={s.batchSize} onChange={(e) => update({ batchSize: Number(e.target.value) || 15 })} />
        </Field>
      </Section>
      <RunBar id={id} label="Embed documents" />
      {out && mean && (
        <Section title={`document_embeddings · ${out.vectors.length} × ${out.axes.length}`}>
          <p className="muted small-text">Average weight per axis across the corpus:</p>
          <VectorBars labels={out.axes} values={mean} top={12} />
        </Section>
      )}
    </>
  );
}

// ---------------- P2 search ----------------
export function SearchPanel({ id, settings: s, corpus }: P<SearchSettings>) {
  const update = useUpdate(id);
  const out = useOut<SearchOutput>(id);
  const emb = useOut<EmbedOutput>(upstream(id, ['embed'])?.id);
  return (
    <>
      <Section title="Question and retrieval settings">
        <Field label="Question (question)">
          <textarea rows={2} value={s.question} placeholder="e.g. What is being done about rising energy costs?" onChange={(e) => update({ question: e.target.value })} />
        </Field>
        <div className="row">
          <Field label="Top k">
            <input type="number" min={1} value={s.topK} onChange={(e) => update({ topK: Number(e.target.value) || 1 })} />
          </Field>
          <Field label="Min. score">
            <input type="number" min={0} max={1} step={0.05} value={s.minScore} onChange={(e) => update({ minScore: Number(e.target.value) })} />
          </Field>
        </div>
      </Section>
      <RunBar id={id} label="Retrieve" />
      {out && corpus && (
        <>
          {emb && (
            <Section title="question_embedding — strongest axes">
              <VectorBars labels={emb.axes} values={out.questionEmbedding} top={6} />
            </Section>
          )}
          <DocTable
            corpus={corpus}
            rows={out.rows}
            title={`Retrieved for “${out.question}”`}
            exportName="retrieved.csv"
            extra={[{ header: 'relevance', values: out.scores, render: (v) => <ScoreBar v={v as number} /> }]}
          />
        </>
      )}
    </>
  );
}

// ---------------- P3 threshold ----------------
export function ThresholdPanel({ id, settings: s, corpus }: P<ThresholdSettings>) {
  const update = useUpdate(id);
  const setOutput = useApp((st) => st.setOutput);
  const src = useOut<SearchOutput>(upstream(id, ['search'])?.id);
  const out = useOut<ThresholdOutput>(id);
  // tool_1 select runs whenever the threshold changes (cheap and deterministic)
  useEffect(() => {
    if (src) setOutput(id, filterByThreshold(src.rows, src.scores, s.threshold));
  }, [src, s.threshold, id, setOutput]);
  if (!src) return <p className="muted">Run the upstream Semantic search node first.</p>;
  return (
    <>
      <Section title="threshold_chart — drag on the chart or use the slider">
        <ThresholdChart scores={src.scores} threshold={s.threshold} onChange={(t) => update({ threshold: t })} />
        <div className="row">
          <input type="range" min={0} max={1} step={0.01} value={s.threshold} onChange={(e) => update({ threshold: Number(e.target.value) })} />
          <span className="mono">{s.threshold.toFixed(2)}</span>
          <span className="muted">→ {out?.rows.length ?? 0} of {src.rows.length} documents kept</span>
        </div>
      </Section>
      {out && corpus && (
        <DocTable corpus={corpus} rows={out.rows} title="retrieved_documents (above threshold)" exportName="thresholded.csv"
          extra={[{ header: 'relevance', values: out.scores, render: (v) => <ScoreBar v={v as number} /> }]} />
      )}
    </>
  );
}

// ---------------- P4 keyword ----------------
export function KeywordPanel({ id, settings: s, corpus }: P<KeywordSettings>) {
  const update = useUpdate(id);
  const out = useOut<KeywordOutput>(id);
  return (
    <>
      <Section title="Keyword (keyword)">
        <form className="row" onSubmit={(e) => { e.preventDefault(); runNode(id); }}>
          <input value={s.keyword} placeholder="e.g. energy" onChange={(e) => update({ keyword: e.target.value })} />
          <label className="chip"><input type="checkbox" checked={s.caseSensitive} onChange={(e) => update({ caseSensitive: e.target.checked })} />case</label>
          <label className="chip"><input type="checkbox" checked={s.wholeWord} onChange={(e) => update({ wholeWord: e.target.checked })} />whole word</label>
        </form>
      </Section>
      <RunBar id={id} label="Search" />
      {out && corpus && (
        <DocTable corpus={corpus} rows={out.rows} title={`keyword_results for “${out.keyword}”`} exportName="keyword.csv"
          highlight={highlightRegex(out.keyword, s.caseSensitive, s.wholeWord)}
          extra={[{ header: 'hits', values: out.hits }]} />
      )}
    </>
  );
}

// ---------------- P5 categorize ----------------
function CategorizeFields({ s, update }: { s: CategorizeSettings | RefineSettings; update: (p: Record<string, unknown>) => void }) {
  return (
    <div className="row">
      <Field label="Categories (k)"><KSelect value={s.k} onChange={(k) => update({ k })} /></Field>
      <Field label="Max words per answer">
        <input type="number" min={1} max={20} value={s.maxWords} onChange={(e) => update({ maxWords: Number(e.target.value) || 5 })} />
      </Field>
      <Field label="Answer facets">
        <input type="number" min={2} max={32} value={s.facets} onChange={(e) => update({ facets: Number(e.target.value) || 12 })} />
      </Field>
    </div>
  );
}

export function CategorizePanel({ id, settings: s, corpus }: P<CategorizeSettings>) {
  const update = useUpdate(id);
  const out = useOut<CategorizeOutput>(id);
  const srcNode = upstream(id, ['threshold', 'search']);
  const src = useOut<SearchOutput | ThresholdOutput>(srcNode?.id);
  return (
    <>
      <Section title="Category question and settings">
        <p className="muted small-text">
          Input: {src ? `${src.rows.length} documents from “${srcNode?.data.kind}”` : 'run an upstream search node first'}.
          model_2 answers the question for every document; answers are embedded and clustered into categories.
        </p>
        <Field label="Category question (category_question)">
          <textarea rows={2} value={s.question} placeholder="e.g. Who is affected?" onChange={(e) => update({ question: e.target.value })} />
        </Field>
        <CategorizeFields s={s} update={update} />
      </Section>
      <RunBar id={id} label="Categorize" />
      {out && corpus && <CategorizationView cat={out} corpus={corpus} />}
    </>
  );
}

function CategorizationView({ cat, corpus, parent }: { cat: CategorizeOutput; corpus: Corpus; parent?: CategorizeOutput }) {
  const parentOf = parent && new Map(parent.rows.map((r, i) => [r, parent.memberships[i]]));
  return (
    <>
      <Section title={`category_names — “${cat.question}”`}>
        <CategoryList cat={cat} />
        <details className="small-text muted">
          <summary>answer facets used by model_2</summary>
          {cat.facets.join(' · ')}
        </details>
      </Section>
      <DocTable
        corpus={corpus}
        rows={cat.rows}
        title="Documents with answers and categories"
        exportName="categories.csv"
        extra={[
          ...(parentOf ? [{ header: 'category', values: cat.rows.map((r) => parent!.names[parentOf.get(r)!]), render: (_v: string | number, i: number) => <CategoryBadge name={parent!.names[parentOf.get(cat.rows[i])!]} index={parentOf.get(cat.rows[i])!} /> }] : []),
          { header: 'answer', values: cat.answers },
          { header: parent ? 'nested category' : 'category', values: cat.memberships.map((m) => cat.names[m]), render: (_v, i) => <CategoryBadge name={cat.names[cat.memberships[i]]} index={cat.memberships[i]} /> },
        ]}
      />
    </>
  );
}

// ---------------- P6 refine ----------------
export function RefinePanel({ id, settings: s, corpus }: P<RefineSettings>) {
  const update = useUpdate(id);
  const out = useOut<RefineOutput>(id);
  const cat = useOut<CategorizeOutput>(upstream(id, ['categorize'])?.id);
  if (!cat) return <p className="muted">Run the upstream Categorize node first.</p>;
  const toggle = (c: number) => update({ chosen: s.chosen.includes(c) ? s.chosen.filter((x) => x !== c) : [...s.chosen, c].sort() });
  return (
    <>
      <Section title="Choose categories (chosen_categories)">
        <CategoryList cat={cat} chosen={s.chosen} onToggle={toggle} />
      </Section>
      <Section title="Follow-up question (next_question)">
        <Field label="Asked of the documents in the chosen categories">
          <textarea rows={2} value={s.question} placeholder="e.g. What response is proposed?" onChange={(e) => update({ question: e.target.value })} />
        </Field>
        <div className="row">
          <Field label="Top k">
            <input type="number" min={1} value={s.topK} onChange={(e) => update({ topK: Number(e.target.value) || 1 })} />
          </Field>
        </div>
        <CategorizeFields s={s} update={update} />
      </Section>
      <RunBar id={id} label="Refine" disabled={!s.chosen.length} />
      {out && corpus && (
        <>
          <p className="muted small-text">
            {out.categoryRows.length} documents in the chosen categories → {out.rows.length} refined documents retrieved by the follow-up question.
          </p>
          <CategorizationView cat={out} corpus={corpus} parent={cat} />
        </>
      )}
    </>
  );
}

// ---------------- P7 map ----------------
export function MapPanel({ id, settings: s, corpus }: P<MapSettings>) {
  const update = useUpdate(id);
  const out = useOut<MapOutput>(id);
  const setOutput = useApp((st) => st.setOutput);
  return (
    <>
      <Section title="Layout settings">
        <div className="row">
          <Field label="Neighbours">
            <input type="number" min={2} max={100} value={s.nNeighbors} onChange={(e) => update({ nNeighbors: Number(e.target.value) || 12 })} />
          </Field>
          <Field label="Min. distance">
            <input type="number" min={0} max={1} step={0.05} value={s.minDist} onChange={(e) => update({ minDist: Number(e.target.value) })} />
          </Field>
          <Field label="Colour by">
            <select value={s.colorBy} onChange={(e) => update({ colorBy: e.target.value })}>
              <option value="">(none)</option>
              {corpus?.columns.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        </div>
      </Section>
      <RunBar id={id} label="Compute map" />
      {out && corpus && (
        <>
          <Section title="scatterplot — drag a lasso to select documents">
            <Scatter corpus={corpus} layout={out.layout} selected={out.selected} colorBy={s.colorBy}
              onSelect={(selected) => setOutput(id, { ...out, selected })} />
          </Section>
          <DocTable corpus={corpus} rows={out.selected} title="document_table (lasso selection)" exportName="lasso.csv" />
        </>
      )}
    </>
  );
}

// ---------------- P8 flow ----------------
export function FlowPanel({ id, settings: s, corpus }: P<FlowExtent>) {
  const update = useUpdate(id);
  const setOutput = useApp((st) => st.setOutput);
  const refineNode = upstream(id, ['refine']);
  const refine = useOut<RefineOutput>(refineNode?.id);
  const cat = useOut<CategorizeOutput>(refineNode ? upstream(refineNode.id, ['categorize'])?.id : undefined);
  const out = useOut<FlowOutput>(id);
  // tool_1 compose runs whenever flow_extent or the upstream categorizations change
  const flow = useMemo(() => (cat && refine ? composeFlow(cat, refine, s) : null), [cat, refine, s]);
  const selection = out?.selection ?? null;
  useEffect(() => {
    if (flow) setOutput(id, { flow, selection, rows: flowDocuments(flow, selection) } satisfies FlowOutput);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow]);
  if (!flow || !cat || !refine) return <p className="muted">Run the upstream Categorize and Refine nodes first.</p>;
  const select = (sel: FlowOutput['selection']) => setOutput(id, { flow, selection: sel, rows: flowDocuments(flow, sel) });
  const rows = out?.rows ?? [];
  const catOf = new Map(cat.rows.map((r, i) => [r, cat.memberships[i]]));
  const nestedOf = new Map(refine.rows.map((r, i) => [r, refine.memberships[i]]));
  return (
    <>
      <Section title="Flow extent (flow_extent)">
        <div className="chips">
          <label className="chip"><input type="checkbox" checked={s.includeRoot} onChange={(e) => update({ includeRoot: e.target.checked })} />start from all retrieved</label>
          <label className="chip"><input type="checkbox" checked={s.showUnselected} onChange={(e) => update({ showUnselected: e.target.checked })} />show categories not refined</label>
          <label className="chip"><input type="checkbox" checked={s.showNotRetrieved} onChange={(e) => update({ showNotRetrieved: e.target.checked })} />show docs not retrieved by follow-up</label>
          <label className="chip">min. docs per band
            <input type="number" min={1} value={s.minLink} style={{ width: 50 }} onChange={(e) => update({ minLink: Number(e.target.value) || 1 })} />
          </label>
        </div>
      </Section>
      <Section title={`flow_diagram — “${cat.question}” → “${refine.question}” (click a band or bar)`}>
        <Sankey flow={flow} selection={selection} onSelect={select} />
      </Section>
      {selection && corpus && (
        <DocTable corpus={corpus} rows={rows} title="flow_documents" exportName="flow-documents.csv"
          extra={[
            { header: 'category', values: rows.map((r) => cat.names[catOf.get(r)!] ?? '') },
            { header: 'nested category', values: rows.map((r) => (nestedOf.has(r) ? refine.names[nestedOf.get(r)!] : '')) },
          ]} />
      )}
    </>
  );
}

