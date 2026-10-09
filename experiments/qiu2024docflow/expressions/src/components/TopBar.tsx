import { useReactFlow } from '@xyflow/react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { starterPipeline } from '../defaults';
import { useApp } from '../store';

/** P9 (save) and P10 (load) live here, next to corpus status. */
export function TopBar() {
  const { corpus, nodes, edges, setPipeline } = useApp();
  const rf = useReactFlow();
  const [saved, setSaved] = useState<string[]>([]);
  const [name, setName] = useState('my pipeline');
  const [msg, setMsg] = useState('');
  const refresh = () => api.listPipelines().then(setSaved).catch(() => setSaved([]));
  useEffect(() => {
    refresh();
  }, []);
  const flash = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(''), 2500);
  };

  // P9: pipeline + save_request -[tool_1 translate]-> saved_pipeline
  const save = async () => {
    const pipeline = {
      corpusName: corpus?.name ?? null,
      nodes: nodes.map(({ id, position, data }) => ({ id, position, kind: data.kind, settings: data.settings })),
      edges: edges.map(({ source, target }) => ({ source, target })),
    };
    try {
      await api.savePipeline(name, pipeline);
      flash(`Saved “${name}”`);
      refresh();
    } catch (e) {
      flash(`Save failed: ${(e as Error).message}`);
    }
  };

  // P10: saved_pipeline + load_request -[tool_1 translate]-> pipeline
  const load = async (n: string) => {
    if (!n) return;
    try {
      const rec = await api.loadPipeline(n);
      const p = rec.pipeline;
      setPipeline(
        p.nodes.map((x: any) => ({ id: x.id, type: 'pipeline', position: x.position, data: { kind: x.kind, settings: x.settings } })),
        p.edges.map((e: any) => ({ id: `${e.source}->${e.target}`, source: e.source, target: e.target })),
      );
      setName(rec.name);
      flash(`Loaded “${rec.name}”${p.corpusName && p.corpusName !== corpus?.name ? ` (saved with corpus ${p.corpusName})` : ''}`);
      setTimeout(() => rf.fitView({ padding: 0.15 }), 50);
    } catch (e) {
      flash(`Load failed: ${(e as Error).message}`);
    }
  };

  return (
    <header className="topbar">
      <strong className="brand">System X</strong>
      <span className="muted">{corpus ? `${corpus.name} · ${corpus.rows.length} docs` : 'no corpus'}</span>
      <span className="grow" />
      <button onClick={() => {
        const p = starterPipeline();
        if (nodes.length && !confirm('Replace the current pipeline with the starter pipeline?')) return;
        setPipeline(p.nodes, p.edges);
        setTimeout(() => rf.fitView({ padding: 0.15 }), 50);
      }}>Starter pipeline</button>
      <input value={name} onChange={(e) => setName(e.target.value)} style={{ width: 140 }} aria-label="pipeline name" />
      <button onClick={save} disabled={!nodes.length}>Save pipeline</button>
      <select value="" onChange={(e) => load(e.target.value)} onFocus={refresh}>
        <option value="">Load pipeline…</option>
        {saved.map((s) => <option key={s} value={s}>{s}</option>)}
      </select>
      {msg && <span className="flash">{msg}</span>}
    </header>
  );
}
