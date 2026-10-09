import { useEffect, useState } from 'react';
import { api } from './api';
import type { AppCtx } from './App';
import {
  CLUSTER_COLORS, KIND_COLOR, KIND_NAME,
  type Concept, type ConceptSetting, type Filter, type OutputKind, type OutputRound, type Pos, type SuggestedConcept,
} from './types';

// ---------------------------------------------------------------- Data (process 1 input)
function parseFile(name: string, text: string): string[] {
  if (name.toLowerCase().endsWith('.csv')) {
    const rows = text.split(/\r?\n/).filter(Boolean).map(parseCsvLine);
    const header = rows[0].map((h) => h.toLowerCase().trim());
    let col = header.findIndex((h) => ['text', 'sentence', 'sentences', 'content'].includes(h));
    if (col < 0) col = 0; else rows.shift();
    return rows.map((r) => r[col] ?? '').filter(Boolean);
  }
  if (name.toLowerCase().endsWith('.json')) {
    const v = JSON.parse(text);
    return (Array.isArray(v) ? v : []).map((x) => (typeof x === 'string' ? x : x?.text ?? x?.sentence ?? '')).filter(Boolean);
  }
  return text.split(/\r?\n/);
}
function parseCsvLine(line: string): string[] {
  const out: string[] = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

export function DataPanel({ onLoad, busy }: { onLoad: (s: string[]) => void; busy: boolean }) {
  const [text, setText] = useState('');
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return (
    <div className="stack">
      <h3>Dataset</h3>
      <p className="muted small">One sentence per line, or upload a .txt, .csv (column "text"/"sentence" or first column) or .json array.</p>
      <div className="row">
        <button onClick={async () => setText(await api<string>('/sample'))}>Use sample sentences</button>
        <label className="button">
          Upload file
          <input type="file" accept=".txt,.csv,.json" hidden onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            setText(parseFile(f.name, await f.text()).join('\n'));
          }} />
        </label>
      </div>
      <textarea rows={14} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste sentences here…" />
      <button className="primary" disabled={busy || lines.length < 5} onClick={() => onLoad(lines)}>
        Embed &amp; map {lines.length} sentences
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- process 2
export function ClusterPanel({ ctx, onClusters }: { ctx: AppCtx; onClusters: (ids: number[], labels: string[]) => void }) {
  const [k, setK] = useState(6);
  const counts = ctx.categoryLabels.map((_, c) => ctx.clusterIds.filter((x) => x === c).length);
  return (
    <div className="stack">
      <h3>Clusters</h3>
      <p className="muted small">k-means on the embeddings, then an LLM names each cluster.</p>
      <div className="row">
        <label>k <input type="number" min={2} max={20} value={k} onChange={(e) => setK(Number(e.target.value))} /></label>
        <button className="primary" disabled={!ctx.dataset.length || !!ctx.busy} onClick={async () => {
          const r = await ctx.run('Clustering and labelling clusters…', () =>
            api<{ clusterIds: number[]; categoryLabels: string[] }>('/clusters', { k }));
          if (r) onClusters(r.clusterIds, r.categoryLabels);
        }}>{ctx.categoryLabels.length ? 'Re-cluster' : 'Cluster'}</button>
      </div>
      <ul className="list">
        {ctx.categoryLabels.map((l, c) => (
          <li key={c}><span className="swatch" style={{ background: CLUSTER_COLORS[c % CLUSTER_COLORS.length] }} />{l} <span className="muted">({counts[c]})</span></li>
        ))}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- process 3
export function FilterPanel({ ctx, filter, setFilter, filtered, onSelect }: {
  ctx: AppCtx; filter: Filter; setFilter: (f: Filter) => void; filtered: Set<number> | null; onSelect: (i: number) => void;
}) {
  const ids = filtered ? [...filtered] : [];
  return (
    <div className="stack">
      <h3>Filter</h3>
      <input placeholder="Text contains…" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} />
      <label className="small"><input type="checkbox" checked={filter.regex} onChange={(e) => setFilter({ ...filter, regex: e.target.checked })} /> regular expression</label>
      {ctx.categoryLabels.length > 0 && (
        <div className="chips">
          {ctx.categoryLabels.map((l, c) => {
            const on = filter.clusters.includes(c);
            return (
              <button key={c} className={on ? 'chip on' : 'chip'} style={{ borderColor: CLUSTER_COLORS[c % CLUSTER_COLORS.length] }}
                onClick={() => setFilter({ ...filter, clusters: on ? filter.clusters.filter((x) => x !== c) : [...filter.clusters, c] })}>{l}</button>
            );
          })}
        </div>
      )}
      <div className="row">
        <span className="muted small">{filtered ? `${ids.length} matching sentences (highlighted on the map)` : 'No filter active'}</span>
        {filtered && <button onClick={() => setFilter({ text: '', regex: false, clusters: [] })}>Clear</button>}
      </div>
      <ul className="list sentences">
        {ids.slice(0, 300).map((i) => <li key={i} className={ctx.selected === i ? 'sel' : ''} onClick={() => onSelect(i)}>{ctx.dataset[i]}</li>)}
      </ul>
    </div>
  );
}

// ---------------------------------------------------------------- processes 4 + 5
export function ConceptPanel({ ctx, setConcepts }: { ctx: AppCtx; setConcepts: (c: Concept[]) => void }) {
  const [useDataset, setUseDataset] = useState(true);
  const [refText, setRefText] = useState('');
  const [features, setFeatures] = useState(32);
  const [epochs, setEpochs] = useState(150);
  const [showConcepts, setShowConcepts] = useState(false);
  const [suggested, setSuggested] = useState<SuggestedConcept[]>([]);
  const [settings, setSettings] = useState<ConceptSetting[]>([]);
  const [count, setCount] = useState(5);
  const latest = [...ctx.rounds].reverse().find((r) => r.kind === 'concept');

  // tool_4 match runs whenever a sentence is selected and concepts exist
  useEffect(() => {
    setSuggested([]); setSettings([]);
    if (ctx.selected === null || !ctx.concepts.length) return;
    api<{ suggestedConcepts: SuggestedConcept[] }>('/concepts/suggest', { index: ctx.selected })
      .then((r) => setSuggested(r.suggestedConcepts)).catch(() => {});
  }, [ctx.selected, ctx.concepts]);

  const maxAct = Math.max(1e-6, ...suggested.map((s) => s.activation));
  const toggle = (c: SuggestedConcept) => setSettings((ss) =>
    ss.some((s) => s.id === c.id) ? ss.filter((s) => s.id !== c.id) : [...ss, { id: c.id, label: c.label, strength: 0.5 }]);

  return (
    <div className="stack">
      <h3>Learn concepts</h3>
      <p className="muted small">Trains a sparse autoencoder on reference sentence embeddings; each feature becomes a concept direction, named by an LLM from its top examples.</p>
      <label className="small"><input type="checkbox" checked={useDataset} onChange={(e) => setUseDataset(e.target.checked)} /> use the loaded dataset as reference sentences</label>
      {!useDataset && <textarea rows={5} value={refText} onChange={(e) => setRefText(e.target.value)} placeholder="Reference sentences, one per line (≥ 20)" />}
      <div className="row">
        <label>features <input type="number" min={4} max={128} value={features} onChange={(e) => setFeatures(Number(e.target.value))} /></label>
        <label>epochs <input type="number" min={10} max={500} value={epochs} onChange={(e) => setEpochs(Number(e.target.value))} /></label>
        <button className="primary" disabled={!!ctx.busy || (useDataset && !ctx.dataset.length)} onClick={async () => {
          const r = await ctx.run('Training concepts and labelling them…', () => api<{ concepts: Concept[] }>('/concepts/train', {
            useDataset, sentences: refText.split(/\r?\n/), features, epochs,
          }));
          if (r) { setConcepts(r.concepts); setShowConcepts(true); }
        }}>{ctx.concepts.length ? 'Retrain' : 'Learn concepts'}</button>
      </div>
      {ctx.concepts.length > 0 && (
        <details open={showConcepts} onToggle={(e) => setShowConcepts((e.target as HTMLDetailsElement).open)}>
          <summary>{ctx.concepts.length} concepts</summary>
          <ul className="list">
            {ctx.concepts.map((c) => (
              <li key={c.id} title={c.examples.join('\n')}><b>{c.label}</b> <span className="muted small">— e.g. “{c.examples[0]}”</span></li>
            ))}
          </ul>
        </details>
      )}

      <h3>Edit the selected sentence with concepts</h3>
      {ctx.selected === null ? <p className="muted">Select a sentence on the map.</p> : !ctx.concepts.length ? <p className="muted">Learn concepts first.</p> : (
        <>
          <div className="muted small">Suggested concepts (by activation on the selected sentence) — click to add</div>
          <ul className="list concepts">
            {suggested.slice(0, 12).map((c) => (
              <li key={c.id} className={settings.some((s) => s.id === c.id) ? 'sel' : ''} onClick={() => toggle(c)}>
                <span className="bar" style={{ width: `${(c.activation / maxAct) * 60}px` }} />{c.label}
              </li>
            ))}
          </ul>
          {settings.length > 0 && (
            <div className="stack settings">
              {settings.map((s) => (
                <div key={s.id} className="row">
                  <span className="grow">{s.label}</span>
                  <input type="range" min={-1} max={1} step={0.05} value={s.strength}
                    onChange={(e) => setSettings((ss) => ss.map((x) => (x.id === s.id ? { ...x, strength: Number(e.target.value) } : x)))} />
                  <span className="num">{s.strength > 0 ? '+' : ''}{s.strength.toFixed(2)}</span>
                  <button className="x" onClick={() => setSettings((ss) => ss.filter((x) => x.id !== s.id))}>×</button>
                </div>
              ))}
            </div>
          )}
          <div className="row">
            <label>sentences <input type="number" min={1} max={20} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
            <button className="primary" disabled={!!ctx.busy || !settings.some((s) => s.strength !== 0)} onClick={() => {
              const sourceIndex = ctx.selected!;
              ctx.run('Steering embedding, inverting and polishing…', async () => {
                const r = await api<{ invertedConceptSentence: { text: string; similarity: number }; conceptSentences: string[] }>(
                  '/concepts/apply', { index: sourceIndex, settings, count });
                await ctx.addRound({
                  kind: 'concept', sourceIndex, sentences: r.conceptSentences, inverted: [r.invertedConceptSentence],
                  description: settings.map((s) => `${s.strength > 0 ? '+' : ''}${s.strength.toFixed(2)} ${s.label}`).join(', '),
                });
              });
            }}>Generate</button>
          </div>
        </>
      )}
      {latest && <RoundView ctx={ctx} round={latest} />}
    </div>
  );
}

// ---------------------------------------------------------------- process 6
export function InterpolatePanel({ ctx, target, pickTarget, setPickTarget }: {
  ctx: AppCtx; target: Pos | null; pickTarget: boolean; setPickTarget: (b: boolean) => void;
}) {
  const [suggestions, setSuggestions] = useState<{ index: number; text: string }[]>([]);
  const [endpoint, setEndpoint] = useState('');
  const [count, setCount] = useState(5);
  const latest = [...ctx.rounds].reverse().find((r) => r.kind === 'interpolation');

  useEffect(() => {
    if (!target) return;
    api<{ endpointSuggestions: { index: number; text: string }[] }>('/interpolate/suggest', { x: target[0], y: target[1] })
      .then((r) => { setSuggestions(r.endpointSuggestions); setEndpoint(r.endpointSuggestions[0]?.text ?? ''); })
      .catch(() => {});
  }, [target]);

  return (
    <div className="stack">
      <h3>Interpolate</h3>
      <p className="muted small">Pick a region of the map, choose an endpoint sentence, and generate sentences along the path between the selected sentence and the endpoint in embedding space.</p>
      {ctx.selected === null ? <p className="muted">Select a start sentence on the map.</p> : (
        <>
          <button className={pickTarget ? 'primary' : ''} onClick={() => setPickTarget(!pickTarget)}>
            {pickTarget ? 'Click on the map… (cancel)' : target ? 'Pick another target on the map' : 'Pick target on the map'}
          </button>
          {suggestions.length > 0 && (
            <>
              <div className="muted small">Sentences near the target — click to use as endpoint</div>
              <ul className="list sentences">
                {suggestions.map((s) => <li key={s.index} className={s.text === endpoint ? 'sel' : ''} onClick={() => setEndpoint(s.text)}>{s.text}</li>)}
              </ul>
            </>
          )}
          <label className="small">Endpoint sentence (editable)</label>
          <textarea rows={2} value={endpoint} onChange={(e) => setEndpoint(e.target.value)} placeholder="Pick a target or type an endpoint sentence" />
          <div className="row">
            <label>steps <input type="number" min={1} max={12} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
            <button className="primary" disabled={!!ctx.busy || !endpoint.trim()} onClick={() => {
              const sourceIndex = ctx.selected!;
              ctx.run('Interpolating, inverting and polishing…', async () => {
                const r = await api<{ invertedInterpolationSentences: { text: string; similarity: number }[]; interpolationSentences: string[] }>(
                  '/interpolate/run', { index: sourceIndex, endpoint, count });
                await ctx.addRound({
                  kind: 'interpolation', sourceIndex, sentences: r.interpolationSentences, inverted: r.invertedInterpolationSentences,
                  description: `→ “${endpoint}”`,
                });
              });
            }}>Interpolate</button>
          </div>
        </>
      )}
      {latest && <RoundView ctx={ctx} round={latest} />}
    </div>
  );
}

// ---------------------------------------------------------------- process 7
export function LLMPanel({ ctx, active }: { ctx: AppCtx; active: boolean }) {
  const [ideas, setIdeas] = useState<string[]>([]);
  const [ideasFor, setIdeasFor] = useState<number | null>(null);
  const [loadingIdeas, setLoadingIdeas] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [count, setCount] = useState(5);
  const latest = [...ctx.rounds].reverse().find((r) => r.kind === 'llm');

  // model_6 generate~ (prompt ideas) is triggered by selecting a sentence while this view is open
  useEffect(() => {
    if (!active || ctx.selected === null || ctx.selected === ideasFor) return;
    const idx = ctx.selected;
    setIdeasFor(idx); setIdeas([]); setLoadingIdeas(true);
    api<{ promptIdeas: string[] }>('/llm/ideas', { index: idx })
      .then((r) => setIdeas(r.promptIdeas)).catch(() => setIdeas([])).finally(() => setLoadingIdeas(false));
  }, [active, ctx.selected, ideasFor]);

  return (
    <div className="stack">
      <h3>Generate with an LLM prompt</h3>
      {ctx.selected === null ? <p className="muted">Select a sentence on the map.</p> : (
        <>
          <div className="muted small">Prompt ideas {loadingIdeas && <span className="spinner" />}</div>
          <ul className="list sentences">
            {ideas.map((p, i) => <li key={i} className={p === prompt ? 'sel' : ''} onClick={() => setPrompt(p)}>{p}</li>)}
          </ul>
          {!loadingIdeas && <button className="link" onClick={() => setIdeasFor(null)}>↻ new ideas</button>}
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Instruction for the LLM, e.g. “Rewrite it as a complaint”" />
          <div className="row">
            <label>sentences <input type="number" min={1} max={20} value={count} onChange={(e) => setCount(Number(e.target.value))} /></label>
            <button className="primary" disabled={!!ctx.busy || !prompt.trim()} onClick={() => {
              const sourceIndex = ctx.selected!;
              ctx.run('Generating sentences…', async () => {
                const r = await api<{ llmSentences: string[] }>('/llm/generate', { index: sourceIndex, prompt, count });
                await ctx.addRound({ kind: 'llm', sourceIndex, sentences: r.llmSentences, description: prompt });
              });
            }}>Generate</button>
          </div>
        </>
      )}
      {latest && <RoundView ctx={ctx} round={latest} />}
    </div>
  );
}

// ---------------------------------------------------------------- processes 8–10: result plot + human modify
function updateRound(ctx: AppCtx, id: number, f: (r: OutputRound) => OutputRound) {
  ctx.setRounds((rs) => rs.map((r) => (r.id === id ? f(r) : r)));
}

export function RoundView({ ctx, round }: { ctx: AppCtx; round: OutputRound }) {
  const col = KIND_COLOR[round.kind];
  return (
    <div className="round" style={{ borderLeftColor: col }}>
      <div className="row">
        <b style={{ color: col }}>{KIND_NAME[round.kind]} #{round.id}</b>
        <span className="muted small grow">from “{ctx.dataset[round.sourceIndex]?.slice(0, 50)}…” {round.description}</span>
        <label className="small"><input type="checkbox" checked={round.visible}
          onChange={(e) => updateRound(ctx, round.id, (r) => ({ ...r, visible: e.target.checked }))} /> on map</label>
      </div>
      {round.inverted && (
        <details className="small">
          <summary className="muted">raw inversion{round.inverted.length > 1 ? 's' : ''}</summary>
          {round.inverted.map((iv, i) => <div key={i} className="muted">{iv.text} <span className="num">(cos {iv.similarity.toFixed(3)})</span></div>)}
        </details>
      )}
      <ul className="list outputs">
        {round.items.map((it, j) => (
          <li key={j} className={it.kept ? '' : 'discarded'}>
            <input type="checkbox" title="keep" checked={it.kept}
              onChange={(e) => updateRound(ctx, round.id, (r) => ({ ...r, items: r.items.map((x, k) => (k === j ? { ...x, kept: e.target.checked } : x)) }))} />
            <textarea rows={2} value={it.text}
              onChange={(e) => updateRound(ctx, round.id, (r) => ({ ...r, items: r.items.map((x, k) => (k === j ? { ...x, text: e.target.value } : x)) }))} />
            <button className="x" title="remove" onClick={() => updateRound(ctx, round.id, (r) => ({ ...r, items: r.items.filter((_, k) => k !== j) }))}>×</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ResultsPanel({ ctx }: { ctx: AppCtx }) {
  const curated = (kind: OutputKind) => ctx.rounds.filter((r) => r.kind === kind)
    .flatMap((r) => r.items.filter((i) => i.kept && i.text.trim()).map((i) => ({
      kind, text: i.text.trim(), edited: i.text !== i.original, source: ctx.dataset[r.sourceIndex], how: r.description, round: r.id,
    })));
  const all = (['concept', 'interpolation', 'llm'] as OutputKind[]).flatMap(curated);
  const download = (name: string, body: string, type: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click();
  };
  const csv = () => ['kind,text,source,how,edited', ...all.map((r) =>
    [r.kind, r.text, r.source, r.how, String(r.edited)].map((v) => `"${v.replace(/"/g, '""')}"`).join(','))].join('\n');
  return (
    <div className="stack">
      <h3>Curated outputs</h3>
      <div className="row">
        {(['concept', 'interpolation', 'llm'] as OutputKind[]).map((k) => (
          <span key={k} className="small"><span className="swatch" style={{ background: KIND_COLOR[k] }} />{KIND_NAME[k]}: {curated(k).length}</span>
        ))}
      </div>
      <div className="row">
        <button disabled={!all.length} onClick={() => download('curated_sentences.json', JSON.stringify(all, null, 2), 'application/json')}>Export JSON</button>
        <button disabled={!all.length} onClick={() => download('curated_sentences.csv', csv(), 'text/csv')}>Export CSV</button>
        <button disabled={!ctx.rounds.length} onClick={() => ctx.setRounds((rs) => rs.map((r) => ({ ...r, visible: true })))}>Show all on map</button>
        <button disabled={!ctx.rounds.length} onClick={() => ctx.setRounds((rs) => rs.map((r) => ({ ...r, visible: false })))}>Hide all</button>
      </div>
      {!ctx.rounds.length && <p className="muted">Outputs from Concepts, Interpolate and LLM appear here. Uncheck or delete items to discard them, edit text to fix them.</p>}
      {[...ctx.rounds].reverse().map((r) => <RoundView key={r.id} ctx={ctx} round={r} />)}
    </div>
  );
}
