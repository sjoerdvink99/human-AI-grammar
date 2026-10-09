// Process 3: modifier_view_1 -> suspect_path_1 -> metapath_summary_1 -> metapath_strategy_1 + operation_note_1
//            -> (backend: modify, train, predict, evaluate) -> model_comparison_1 -> human select (loop)
import { Fragment, useEffect, useMemo, useState } from 'react';
import type { InterpretivePath, MetapathStat, MetapathStrategy, MetapathSummary, VersionData } from '../../../shared/types.ts';
import { api, type JobStatus } from '../api.ts';
import { fmt, TYPE_COLORS, useApp } from '../state.tsx';
import { Legend, PathGraph, PathList, PathText } from './PathGraph.tsx';

export function Refine() {
  const { active, comparison } = useApp();
  if (!active) return <div className="empty">Run process 1 first.</div>;
  return (
    <div className="refine">
      <div className="grid-refine">
        <ModifierView />
        <SummaryView />
        <StrategyForm />
      </div>
      {comparison && <Comparison from={comparison.from} to={comparison.to} />}
      <History />
    </div>
  );
}

/** modifier_view_1: inspect path patterns and pick a suspect path. */
function ModifierView() {
  const { activeId, primaryGene, partnerGene, suspectPath, setSuspectPath } = useApp();
  const [stats, setStats] = useState<MetapathStat[]>([]);
  const [openMp, setOpenMp] = useState<string | null>(null);
  const [examples, setExamples] = useState<InterpretivePath[]>([]);
  const [pairPaths, setPairPaths] = useState<InterpretivePath[]>([]);
  useEffect(() => {
    if (activeId != null) api.metapaths(activeId).then(setStats);
  }, [activeId]);
  useEffect(() => {
    if (activeId == null || !openMp) return setExamples([]);
    api.metapathExamples(activeId, openMp).then(setExamples);
  }, [activeId, openMp]);
  useEffect(() => {
    if (activeId == null || !primaryGene || !partnerGene) return setPairPaths([]);
    api.paths(activeId, primaryGene, partnerGene).then(setPairPaths);
  }, [activeId, primaryGene, partnerGene]);
  const total = stats.reduce((s, m) => s + m.pathCount, 0) || 1;
  return (
    <section className="card scroll">
      <h2>Path patterns <small>v{activeId}</small></h2>
      {pairPaths.length > 0 && (
        <>
          <h3>Paths for {primaryGene} × {partnerGene}</h3>
          <PathList paths={pairPaths} selected={suspectPath} onSelect={setSuspectPath} />
        </>
      )}
      <h3>Metapaths across all explanations</h3>
      <table className="table">
        <thead><tr><th>Metapath</th><th>share</th><th>pairs</th></tr></thead>
        <tbody>
          {stats.slice(0, 25).map((m) => (
            <Fragment key={m.metapath}>
              <tr className={openMp === m.metapath || suspectPath?.metapath === m.metapath ? 'sel' : ''} onClick={() => setOpenMp(openMp === m.metapath ? null : m.metapath)}>
                <td><Metapath mp={m.metapath} /></td>
                <td><span className="hbar" style={{ width: `${(m.pathCount / total) * 200}px` }} /> {Math.round((m.pathCount / total) * 100)}%</td>
                <td className="num">{m.pairCount}</td>
              </tr>
              {openMp === m.metapath && (
                <tr className="nested">
                  <td colSpan={3}>
                    <PathList paths={examples} selected={suspectPath} onSelect={setSuspectPath} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
      <p className="hint">Click a path to mark it as the suspect (implausible) path.</p>
    </section>
  );
}

export function Metapath({ mp }: { mp: string }) {
  const parts = mp.split(/ -([a-z_]+)- /);
  return (
    <span className="metapath">
      {parts.map((p, i) => (i % 2 === 0 ? <b key={i} style={{ color: TYPE_COLORS[p] }}>{p.replace(/([a-z])([A-Z])/g, '$1 $2')}</b> : <i key={i}> {p.replace(/_/g, ' ')} </i>))}
    </span>
  );
}

/** metapath_summary_1 */
function SummaryView() {
  const { activeId, suspectPath } = useApp();
  const [sum, setSum] = useState<MetapathSummary | null>(null);
  useEffect(() => {
    if (activeId == null || !suspectPath) return setSum(null);
    api.metapathSummary(activeId, suspectPath).then(setSum);
  }, [activeId, suspectPath]);
  if (!suspectPath) return <section className="card"><h2>Metapath summary</h2><div className="empty">Select a suspect path.</div></section>;
  if (!sum) return <section className="card"><h2>Metapath summary</h2><div className="empty">Loading…</div></section>;
  const maxTop = Math.max(...sum.top.map((t) => t.pathCount), sum.metapath.pathCount);
  const inTop = sum.top.some((t) => t.metapath === sum.metapath.metapath);
  return (
    <section className="card scroll">
      <h2>Metapath summary</h2>
      <div className="suspect"><PathText path={sum.suspect} /></div>
      <Legend />
      <PathGraph paths={[sum.suspect]} height={130} width={460} />
      <div className="statrow">
        <div><b>{sum.metapath.pathCount}</b><span>paths with this metapath</span></div>
        <div><b>{sum.metapath.pairCount}</b><span>predicted pairs explained</span></div>
        <div><b>{fmt(sum.metapath.meanScore, 2)}</b><span>mean path score</span></div>
        <div><b>{sum.metapath.kgInstances}</b><span>KG edges involved</span></div>
      </div>
      <h3>Intermediate nodes</h3>
      <table className="table">
        <thead><tr><th>Node</th><th>Type</th><th>KG degree</th><th>explanation paths through it</th></tr></thead>
        <tbody>
          {sum.intermediates.map((n) => (
            <tr key={n.id}>
              <td><b style={{ color: TYPE_COLORS[n.type] }}>{n.name}</b></td>
              <td>{n.type}</td>
              <td className="num">{n.degree}</td>
              <td className="num">{n.pathCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Relations on this path (KG totals)</h3>
      <div className="chips">{sum.relationCounts.map((r) => <span key={r.relation} className="chip">{r.relation.replace(/_/g, ' ')}: {r.edges}</span>)}</div>
      <h3>Most frequent metapaths</h3>
      <div className="mpbars">
        {[...sum.top, ...(inTop ? [] : [sum.metapath])].map((t) => (
          <div key={t.metapath} className={t.metapath === sum.metapath.metapath ? 'sel' : ''}>
            <span className="track"><span style={{ width: `${(t.pathCount / maxTop) * 100}%` }} /></span>
            <Metapath mp={t.metapath} />
          </div>
        ))}
      </div>
    </section>
  );
}

const SCOPES: { key: MetapathStrategy['scope']; label: string; help: string }[] = [
  { key: 'relation_via_node', label: 'Remove a relation at a node', help: 'Delete every KG edge of the chosen relation attached to the chosen intermediate node (e.g. all “has function → protein binding” links).' },
  { key: 'metapath_via_node', label: 'Remove this metapath through a node', help: 'Delete the edges at the chosen node that occur in explanation paths of this metapath.' },
  { key: 'metapath_all', label: 'Remove all instances of this metapath', help: 'Delete every KG edge used by any explanation path of this metapath.' },
  { key: 'path_edges', label: 'Remove specific edges of this path', help: 'Delete only the ticked edges of the suspect path.' },
];

/** metapath_strategy_1 + operation_note_1 (human specify), then triggers tool_1 modify + retraining. */
function StrategyForm() {
  const { activeId, suspectPath, nodeById, refreshBoot, setComparison } = useApp();
  const [scope, setScope] = useState<MetapathStrategy['scope']>('relation_via_node');
  const [nodeId, setNodeId] = useState('');
  const [relation, setRelation] = useState('');
  const [edgeIds, setEdgeIds] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState<{ count: number; affectedPairs: number } | null>(null);
  const [job, setJob] = useState<JobStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const intermediates = suspectPath?.nodes.slice(1, -1) ?? [];
  useEffect(() => {
    if (!suspectPath) return;
    const mid = suspectPath.nodes.slice(1, -1);
    // default: the highest-degree intermediate that is not a gene, else the first
    const nonGene = mid.find((n) => nodeById.get(n)?.type !== 'Gene');
    const n = nonGene ?? mid[0] ?? '';
    setNodeId(n);
    setEdgeIds([]);
    setNote('');
  }, [suspectPath, nodeById]);
  const relationsAtNode = useMemo(() => {
    if (!suspectPath || !nodeId) return [];
    const i = suspectPath.nodes.indexOf(nodeId);
    return Array.from(new Set([suspectPath.relations[i - 1], suspectPath.relations[i]].filter(Boolean)));
  }, [suspectPath, nodeId]);
  useEffect(() => {
    setRelation(relationsAtNode[0] ?? '');
  }, [relationsAtNode]);

  const strategy: MetapathStrategy | null = suspectPath
    ? { scope, metapath: suspectPath.metapath, nodeId: nodeId || undefined, relation: relation || undefined, edgeIds: scope === 'path_edges' ? edgeIds : undefined }
    : null;
  const strategyKey = JSON.stringify(strategy);
  useEffect(() => {
    setPreview(null);
    if (!strategy || activeId == null) return;
    if (scope === 'path_edges' && edgeIds.length === 0) return;
    if ((scope === 'relation_via_node' || scope === 'metapath_via_node') && !nodeId) return;
    const t = setTimeout(() => api.preview(activeId, strategy).then(setPreview).catch(() => setPreview(null)), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strategyKey, activeId]);

  useEffect(() => {
    if (!job?.running) return;
    const t = setInterval(async () => {
      const s = await api.status();
      setJob(s);
      if (!s.running) {
        clearInterval(t);
        if (s.error) setError(s.error);
        else if (s.resultVersion != null && activeId != null) {
          await refreshBoot();
          setComparison({ from: activeId, to: s.resultVersion });
        }
      }
    }, 500);
    return () => clearInterval(t);
  }, [job?.running, activeId, refreshBoot, setComparison]);

  const submit = async () => {
    if (!strategy || activeId == null) return;
    setError(null);
    try {
      await api.retrain(activeId, strategy, note);
      setJob(await api.status());
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!suspectPath) return <section className="card"><h2>Removal strategy</h2><div className="empty">Select a suspect path first.</div></section>;
  const name = (id: string) => nodeById.get(id)?.name ?? id;
  return (
    <section className="card">
      <h2>Removal strategy</h2>
      <div className="scopes">
        {SCOPES.map((s) => (
          <label key={s.key} className={scope === s.key ? 'sel' : ''}>
            <input type="radio" checked={scope === s.key} onChange={() => setScope(s.key)} />
            <b>{s.label}</b>
            <div className="hint">{s.help}</div>
          </label>
        ))}
      </div>
      {(scope === 'relation_via_node' || scope === 'metapath_via_node') && (
        <div className="field">
          <label>Node</label>
          <select value={nodeId} onChange={(e) => setNodeId(e.target.value)}>
            {intermediates.map((n) => <option key={n} value={n}>{name(n)} ({nodeById.get(n)?.type})</option>)}
          </select>
        </div>
      )}
      {scope === 'relation_via_node' && (
        <div className="field">
          <label>Relation</label>
          <select value={relation} onChange={(e) => setRelation(e.target.value)}>
            {relationsAtNode.map((r) => <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>)}
          </select>
        </div>
      )}
      {scope === 'path_edges' && (
        <div className="field">
          {suspectPath.edgeIds.map((id, i) => (
            <label key={id} className="edgecheck">
              <input type="checkbox" checked={edgeIds.includes(id)} onChange={(e) => setEdgeIds(e.target.checked ? [...edgeIds, id] : edgeIds.filter((x) => x !== id))} />
              {name(suspectPath.nodes[i])} — {suspectPath.relations[i].replace(/_/g, ' ')} — {name(suspectPath.nodes[i + 1])}
            </label>
          ))}
        </div>
      )}
      <div className="preview">
        {preview ? <>Removes <b>{preview.count}</b> KG edges · touches explanations of <b>{preview.affectedPairs}</b> predicted pairs</> : <span className="hint">Preview appears once the rule is complete.</span>}
      </div>
      <div className="field">
        <label>Operation memo (why this change?)</label>
        <textarea rows={3} value={note} placeholder="e.g. 'protein binding' is too generic to explain synthetic lethality" onChange={(e) => setNote(e.target.value)} />
      </div>
      <button className="primary" disabled={!preview?.count || !note.trim() || job?.running} onClick={submit}>
        Prune knowledge graph &amp; retrain
      </button>
      {job && (
        <ol className="steps">
          {job.steps.map((s) => (
            <li key={s.key} className={s.status}><span className="dot" /><b>{s.actor}</b> {s.label}{s.detail && <div className="detail">{s.detail}</div>}</li>
          ))}
        </ol>
      )}
      {error && <div className="error">{error}</div>}
    </section>
  );
}

/** model_comparison_1 and the human select that closes the loop. */
function Comparison({ from, to }: { from: number; to: number }) {
  const { getVersion, setActive, setComparison, setSuspectPath, primaryGene, boot } = useApp();
  const [a, setA] = useState<VersionData | null>(null);
  const [b, setB] = useState<VersionData | null>(null);
  const [gene, setGene] = useState(primaryGene ?? '');
  const [mpA, setMpA] = useState<MetapathStat[]>([]);
  const [mpB, setMpB] = useState<MetapathStat[]>([]);
  useEffect(() => {
    getVersion(from).then(setA);
    getVersion(to).then(setB);
    api.metapaths(from).then(setMpA);
    api.metapaths(to).then(setMpB);
  }, [from, to, getVersion]);
  useEffect(() => {
    if (!gene && a) setGene(a.predictions[0].a);
  }, [a, gene]);
  if (!a || !b) return <section className="card"><div className="empty">Loading comparison…</div></section>;

  const mp = b.summary.strategy?.metapath;
  const share = (s: MetapathStat[]) => {
    const tot = s.reduce((x, m) => x + m.pathCount, 0) || 1;
    return ((s.find((m) => m.metapath === mp)?.pathCount ?? 0) / tot) * 100;
  };
  const novel = (v: VersionData) => v.predictions.filter((p) => p.a < p.b && p.status === 'novel' && p.score >= 0.5).length;

  return (
    <section className="card comparison">
      <h2>Model comparison: v{from} → v{to}</h2>
      <p className="hint">Strategy: <code>{b.summary.strategy?.scope}</code> · removed {b.summary.removedEdges} edges · memo: “{b.summary.note}”</p>
      <div className="grid-compare">
        <div>
          <h3>Performance</h3>
          <table className="table">
            <thead><tr><th>Metric</th><th>v{from}</th><th>v{to}</th><th>Δ</th></tr></thead>
            <tbody>
              {a.summary.performance.map((m, i) => {
                const n = b.summary.performance[i].value;
                const d = n - m.value;
                return (
                  <tr key={m.metric}>
                    <td>{m.metric}</td>
                    <td className="num">{fmt(m.value)}</td>
                    <td className="num">{fmt(n)}</td>
                    <td className={`num ${d > 0.0005 ? 'up' : d < -0.0005 ? 'down' : ''}`}>{d > 0 ? '+' : ''}{fmt(d)}</td>
                  </tr>
                );
              })}
              <tr><td>novel pairs ≥0.5</td><td className="num">{novel(a)}</td><td className="num">{novel(b)}</td><td className="num">{novel(b) - novel(a)}</td></tr>
              <tr><td>share of targeted metapath</td><td className="num">{share(mpA).toFixed(1)}%</td><td className="num">{share(mpB).toFixed(1)}%</td><td className="num">{(share(mpB) - share(mpA)).toFixed(1)}</td></tr>
            </tbody>
          </table>
        </div>
        <div>
          <h3>
            Partner rank changes for{' '}
            <select value={gene} onChange={(e) => setGene(e.target.value)}>
              {boot!.nodes.filter((n) => n.type === 'Gene').map((n) => <option key={n.id}>{n.id}</option>)}
            </select>
          </h3>
          <RankSlope a={a} b={b} gene={gene} />
        </div>
      </div>
      <div className="row">
        <button className="primary" onClick={async () => { await setActive(to); setComparison(null); setSuspectPath(null); }}>
          Adopt v{to} and continue refining
        </button>
        <button onClick={() => { setComparison(null); setSuspectPath(null); }}>Keep v{from}</button>
      </div>
    </section>
  );
}

function RankSlope({ a, b, gene }: { a: VersionData; b: VersionData; gene: string }) {
  const ra = a.predictions.filter((p) => p.a === gene);
  const rb = b.predictions.filter((p) => p.a === gene);
  const partners = Array.from(new Set([...ra, ...rb].map((p) => p.b)));
  const K = 21;
  const H = 360;
  const y = (r: number | undefined) => 14 + ((Math.min(r ?? K, K) - 1) / (K - 1)) * (H - 28);
  return (
    <svg width={360} height={H} className="slope">
      <text x={80} y={10} className="axis-label" textAnchor="middle">before</text>
      <text x={280} y={10} className="axis-label" textAnchor="middle">after</text>
      {partners.map((p) => {
        const r1 = ra.find((x) => x.b === p)?.rank;
        const r2 = rb.find((x) => x.b === p)?.rank;
        const up = (r2 ?? K) < (r1 ?? K);
        const down = (r2 ?? K) > (r1 ?? K);
        const status = (ra.find((x) => x.b === p) ?? rb.find((x) => x.b === p))!.status;
        return (
          <g key={p}>
            <line x1={90} x2={270} y1={y(r1)} y2={y(r2)} stroke={up ? '#2e8b57' : down ? '#c0392b' : '#999'} strokeOpacity={0.7} />
            {r1 && <text x={84} y={y(r1) + 3} textAnchor="end" className={`slope-label ${status}`}>{p} {r1}</text>}
            {r2 && <text x={276} y={y(r2) + 3} className={`slope-label ${status}`}>{r2} {p}</text>}
          </g>
        );
      })}
      <text x={180} y={H - 2} textAnchor="middle" className="axis-label">bottom = dropped out of top 20</text>
    </svg>
  );
}

/** Version history: every round of the loop is kept for comparison or revert. */
function History() {
  const { boot, activeId, setActive, setComparison, nodeById } = useApp();
  if (!boot || boot.versions.length < 2) return null;
  return (
    <section className="card">
      <h2>Refinement history</h2>
      <table className="table">
        <thead><tr><th>Version</th><th>From</th><th>Strategy</th><th>Memo</th><th>Removed</th><th>AUROC</th><th>AUPRC</th><th /></tr></thead>
        <tbody>
          {boot.versions.map((v) => (
            <tr key={v.id} className={v.id === activeId ? 'sel' : ''}>
              <td>v{v.id}{v.id === activeId && ' (active)'}</td>
              <td>{v.parentId ? `v${v.parentId}` : '—'}</td>
              <td>{v.strategy ? <><code>{v.strategy.scope}</code> {v.strategy.relation?.replace(/_/g, ' ')} {v.strategy.nodeId ? nodeById.get(v.strategy.nodeId)?.name : ''}</> : 'initial'}</td>
              <td>{v.note}</td>
              <td className="num">{v.removedEdges}</td>
              <td className="num">{fmt(v.performance[0].value)}</td>
              <td className="num">{fmt(v.performance[1].value)}</td>
              <td>
                {v.id !== activeId && <button onClick={() => setActive(v.id)}>make active</button>}
                {v.parentId && <button onClick={() => setComparison({ from: v.parentId!, to: v.id })}>compare</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
