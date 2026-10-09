// Processes 2–5 around the shared thinking_map artifact.
import { useEffect, useMemo, useState } from 'react';
import type { CarImage, DesignFeature, MapNode, ThinkingMap } from '../../shared/types.ts';
import type { Ctx } from './App.tsx';
import { ForceGraph, type GEdge, type GNode } from './ForceGraph.tsx';

function pathTo(map: ThinkingMap, id: string): MapNode[] {
  const out: MapNode[] = [];
  let cur: string | undefined = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const n = map.nodes.find((x) => x.id === cur);
    if (!n) break;
    out.unshift(n);
    cur = map.edges.find((e) => e.target === cur)?.source;
  }
  return out;
}

export function ThinkingMapView(ctx: Ctx) {
  const { s, run, busy } = ctx;
  const map = s.thinkingMap;
  const [word, setWord] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const images = useMemo(() => new Map<string, CarImage>([...s.carImages, ...s.uploadedImages, ...s.generatedImages].map((i) => [i.id, i])), [s]);

  const path = map && selected ? pathTo(map, selected) : [];
  const pathIds = new Set(path.map((n) => n.id));
  const graph = useMemo(() => {
    if (!map) return null;
    const nodes: GNode[] = map.nodes.map((n) => ({
      id: n.id,
      label: n.label,
      kind: n.type === 'word' ? (n.status === 'suggested' ? 'suggested' : 'word') : n.type,
      img: n.imageId ? images.get(n.imageId)?.src : undefined,
      highlight: n.status === 'selected' ? 'selected' : n.id === s.focusWord ? 'focus' : pathIds.has(n.id) ? 'path' : undefined,
    }));
    const edges: GEdge[] = map.edges.map((e) => ({ ...e, highlight: pathIds.has(e.source) && pathIds.has(e.target) }));
    return { nodes, edges };
  }, [map, images, s.focusWord, selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const node = map?.nodes.find((n) => n.id === selected);
  const netWords = s.semanticNetwork?.words.map((w) => w.word) ?? [];

  return (
    <div className="cols">
      <section className="panel wide">
        <div className="row">
          <input list="networds" placeholder="Target Kansei word, e.g. sporty" value={word} onChange={(e) => setWord(e.target.value)} />
          <datalist id="networds">{netWords.map((w) => <option key={w} value={w} />)}</datalist>
          <button disabled={!!busy || !word.trim() || !s.semanticNetwork} onClick={() => { setSelected('root'); run('Starting thinking map and expanding', '/api/p2/start', { kanseiWord: word }); }}>
            {map ? 'Start new map' : 'Start thinking map'}
          </button>
          {!s.semanticNetwork && <span className="muted">Build the semantic network first (tab 1).</span>}
          {map && <span className="muted">version {map.version} · {map.nodes.length} nodes</span>}
        </div>
        {graph ? <ForceGraph nodes={graph.nodes} edges={graph.edges} selected={selected} onSelect={setSelected} height={680} radial />
          : <p className="muted">Enter the Kansei word you want the design to express. The map grows from it.</p>}
        <Legend />
      </section>

      <aside className="sidebar">
        {map && node && <NodePanel {...ctx} node={node} path={path} />}
        {map && s.lastExpansion && (
          <details className="panel" open>
            <summary>Last expansion of “{s.lastExpansion.focus}”</summary>
            <p className="small"><b>Related words from feedback</b> (embedding match): {s.lastExpansion.related.join(', ') || '—'}</p>
            <p className="small"><b>Model suggestions</b> (added to map): {s.lastExpansion.suggested.join(', ')}</p>
          </details>
        )}
        {map && s.recommendedImages.length > 0 && <ReferencesPanel {...ctx} images={images} />}
        {map && s.features.some((f) => s.carImages.some((c) => c.id === f.imageId)) && <FeaturesPanel {...ctx} images={images} />}
        {map && s.candidateFeatures.length > 0 && <GeneratePanel {...ctx} />}
        {map && <ImportPanel {...ctx} />}
        {!map && <p className="muted panel">Panels for references, features, generation and imports appear as the map grows.</p>}
        {busy && <p className="muted">Working…</p>}
      </aside>
    </div>
  );
}

function Legend() {
  return (
    <div className="legend small">
      <span className="lg root">root</span><span className="lg suggested">suggested word</span><span className="lg focus">focus</span>
      <span className="lg path">Kansei path</span><span className="lg image">reference</span><span className="lg feature">feature</span>
      <span className="lg generated">generated</span><span className="lg imported">imported</span>
    </div>
  );
}

function NodePanel({ s, run, busy, node, path }: Ctx & { node: MapNode; path: MapNode[] }) {
  const isWord = node.type === 'word' || node.type === 'root';
  const img = node.imageId ? [...s.carImages, ...s.uploadedImages, ...s.generatedImages].find((i) => i.id === node.imageId) : undefined;
  return (
    <div className="panel">
      <h3>{node.label}</h3>
      <p className="small muted">{node.type}{node.round ? ` · round ${node.round}` : ''}</p>
      {img && <img className="big" src={img.src} alt={img.name} />}
      {isWord && (
        <>
          <p className="small">Kansei path: <b>{path.filter((n) => n.type === 'word' || n.type === 'root').map((n) => n.label).join(' → ')}</b></p>
          <div className="row">
            <button disabled={!!busy} onClick={() => run(`Expanding “${node.label}”`, '/api/p2/expand', { nodeId: node.id })}>Expand from this word</button>
            <button className="secondary" disabled={!!busy} onClick={() => run('Matching reference images', '/api/p3/recommend', { nodeId: node.id })}>Find references for path</button>
          </div>
        </>
      )}
      {node.type === 'imported' && (
        <button disabled={!!busy} onClick={() => run('Extracting features of imported reference', '/api/p5/extract', { imageId: node.imageId })}>Extract features</button>
      )}
    </div>
  );
}

function ReferencesPanel({ s, run, busy, images }: Ctx & { images: Map<string, CarImage> }) {
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  useEffect(() => setChosen(new Set()), [s.recommendedImages]);
  return (
    <details className="panel" open>
      <summary>Recommended references for “{s.kanseiPath.join(' → ')}”</summary>
      <div className="thumbs pick">
        {s.recommendedImages.map((r) => {
          const img = images.get(r.imageId)!;
          const on = chosen.has(r.imageId);
          return (
            <figure key={r.imageId} className={on ? 'on' : ''} onClick={() => { const n = new Set(chosen); on ? n.delete(r.imageId) : n.add(r.imageId); setChosen(n); }}>
              <img src={img.src} alt={img.name} />
              <figcaption>{img.name} <span className="bar"><span style={{ width: `${r.score * 100}%` }} /></span></figcaption>
            </figure>
          );
        })}
      </div>
      <button disabled={!!busy || !chosen.size} onClick={() => run('Extracting design features', '/api/p3/extract', { imageIds: [...chosen] })}>Extract features from {chosen.size || ''} chosen</button>
    </details>
  );
}

function FeaturesPanel({ s, run, busy, images }: Ctx & { images: Map<string, CarImage> }) {
  const refFeatures = s.features.filter((f) => s.carImages.some((c) => c.id === f.imageId));
  const [edits, setEdits] = useState<Map<string, DesignFeature>>(new Map());
  useEffect(() => setEdits(new Map(s.candidateFeatures.map((f) => [f.id, f]))), [s.candidateFeatures]);
  const byImage = new Map<string, DesignFeature[]>();
  refFeatures.forEach((f) => byImage.set(f.imageId, [...(byImage.get(f.imageId) ?? []), f]));
  const toggle = (f: DesignFeature) => { const n = new Map(edits); n.has(f.id) ? n.delete(f.id) : n.set(f.id, { ...f }); setEdits(n); };
  const edit = (id: string, field: keyof DesignFeature, v: string) => { const n = new Map(edits); n.set(id, { ...n.get(id)!, [field]: v }); setEdits(n); };
  return (
    <details className="panel" open>
      <summary>Reference features</summary>
      {[...byImage].map(([imageId, feats]) => (
        <div key={imageId} className="featgroup">
          <div className="small"><img className="tiny" src={images.get(imageId)?.src} alt="" /> <b>{images.get(imageId)?.name}</b></div>
          {feats.map((f) => {
            const e = edits.get(f.id);
            return (
              <div key={f.id} className={e ? 'feature on' : 'feature'}>
                <label><input type="checkbox" checked={!!e} onChange={() => toggle(f)} /> <b>{f.component}</b>: {f.description} <i>({f.kansei})</i></label>
                {e && (
                  <div className="editf">
                    <input value={e.component} onChange={(x) => edit(f.id, 'component', x.target.value)} />
                    <textarea rows={2} value={e.description} onChange={(x) => edit(f.id, 'description', x.target.value)} />
                    <input value={e.kansei} onChange={(x) => edit(f.id, 'kansei', x.target.value)} placeholder="feeling" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <button disabled={!!busy || !edits.size} onClick={() => run('Saving candidate features', '/api/p3/candidates', { features: [...edits.values()] })}>
        Use {edits.size} as candidate features
      </button>
    </details>
  );
}

function GeneratePanel({ s, run, busy }: Ctx) {
  const [prompt, setPrompt] = useState(s.promptHistory.at(-1) ?? s.suggestedPrompt ?? '');
  const [n, setN] = useState(3);
  useEffect(() => { if (s.suggestedPrompt) setPrompt(s.suggestedPrompt); }, [s.suggestedPrompt]);
  const onMap = new Set(s.thinkingMap?.nodes.filter((x) => x.type === 'generated').map((x) => x.imageId));
  const rounds = [...new Set(s.generatedImages.map((g) => g.round))].reverse();
  return (
    <details className="panel" open>
      <summary>Generate concepts</summary>
      <p className="small muted">Candidates: {s.candidateFeatures.map((f) => f.component).join(', ')}</p>
      <button className="secondary" disabled={!!busy} onClick={() => run('Composing prompt', '/api/p4/suggest-prompt')}>{s.suggestedPrompt ? 'Regenerate prompt suggestion' : 'Suggest prompt'}</button>
      <textarea rows={6} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Prompt for the image generator (edit freely)" />
      <div className="row">
        <label>images <select value={n} onChange={(e) => setN(Number(e.target.value))}>{[1, 2, 3, 4].map((x) => <option key={x}>{x}</option>)}</select></label>
        <button disabled={!!busy || prompt.trim().length < 5} onClick={() => run('Generating concepts', '/api/p4/generate', { prompt, n })}>Generate</button>
      </div>
      {rounds.map((r) => (
        <div key={r} className="round">
          <p className="small muted">Round {r}: “{s.generatedImages.find((g) => g.round === r)?.prompt.slice(0, 90)}…”</p>
          <div className="thumbs">
            {s.generatedImages.filter((g) => g.round === r).map((g) => (
              <figure key={g.id}>
                <img src={g.src} alt={g.name} />
                <figcaption>{g.name}
                  {onMap.has(g.id) ? <span className="muted"> · on map</span> : <button className="link" disabled={!!busy} onClick={() => run('Adding to map', '/api/p4/choose', { imageId: g.id })}>add to map</button>}
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      ))}
    </details>
  );
}

function ImportPanel({ s, run, busy }: Ctx) {
  const imported = s.features.filter((f) => s.uploadedImages.some((u) => u.id === f.imageId));
  const [sel, setSel] = useState<Set<string>>(new Set(s.importedFeatureSelection));
  useEffect(() => setSel(new Set(s.importedFeatureSelection)), [s.importedFeatureSelection]);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const fd = new FormData();
    [...files].forEach((f) => fd.append('images', f));
    await run('Uploading references', '/api/p5/upload', fd);
  }
  return (
    <details className="panel" open={s.uploadedImages.length > 0}>
      <summary>Import own references</summary>
      <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" multiple disabled={!!busy} onChange={(e) => upload(e.target.files)} />
      <div className="thumbs">
        {s.uploadedImages.map((u) => (
          <figure key={u.id}>
            <img src={u.src} alt={u.name} />
            <figcaption>{u.name} <button className="link" disabled={!!busy} onClick={() => run('Extracting features of imported reference', '/api/p5/extract', { imageId: u.id })}>extract features</button></figcaption>
          </figure>
        ))}
      </div>
      {imported.length > 0 && (
        <>
          {imported.map((f) => (
            <label key={f.id} className={sel.has(f.id) ? 'feature on' : 'feature'}>
              <input type="checkbox" checked={sel.has(f.id)} onChange={() => { const n = new Set(sel); n.has(f.id) ? n.delete(f.id) : n.add(f.id); setSel(n); }} />
              <b>{f.component}</b>: {f.description} <i>({f.kansei})</i>
            </label>
          ))}
          <button disabled={!!busy} onClick={() => run('Saving selection', '/api/p5/select', { featureIds: [...sel] })}>Mark {sel.size} selected on map</button>
        </>
      )}
    </details>
  );
}
