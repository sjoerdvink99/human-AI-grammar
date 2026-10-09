// Process 2: overview_1 -> disease_1 -> disease_overview_1 -> primary_gene_1 -> partner_table_1
//            -> partner_gene_1 -> selected_paths_1* + interpretation_view_1
import { useEffect, useMemo, useState } from 'react';
import type { InterpretivePath, PredictionRow } from '../../../shared/types.ts';
import { api } from '../api.ts';
import { fmt, STATUS_LABEL, useApp } from '../state.tsx';
import { Legend, PathGraph, PathList } from './PathGraph.tsx';

export function Explore() {
  const { active } = useApp();
  if (!active) return <div className="empty">Run process 1 first.</div>;
  return (
    <div className="grid-explore">
      <div className="col">
        <Overview predictions={active.predictions} />
        <GeneList predictions={active.predictions} />
      </div>
      <PartnerTable predictions={active.predictions} />
      <Interpretation />
    </div>
  );
}

/** overview_1 (tool_2 translate) with disease selection (human select). */
function Overview({ predictions }: { predictions: PredictionRow[] }) {
  const { boot, disease, setDisease } = useApp();
  const stats = useMemo(() => {
    return boot!.diseases.map((d) => {
      const genes = Object.entries(boot!.geneDiseases).filter(([, ds]) => ds.includes(d)).length;
      const rows = predictions.filter((p) => p.a < p.b && p.diseases.includes(d) && p.score >= 0.5);
      return { d, genes, novel: rows.filter((r) => r.status === 'novel').length, known: rows.filter((r) => r.status !== 'novel').length };
    });
  }, [boot, predictions]);
  const max = Math.max(...stats.map((s) => s.novel + s.known), 1);
  const hist = useMemo(() => {
    const bins = new Array(10).fill(0);
    for (const p of predictions) if (p.a < p.b && (!disease || p.diseases.includes(disease))) bins[Math.min(9, Math.floor(p.score * 10))]++;
    return bins;
  }, [predictions, disease]);
  const hmax = Math.max(...hist, 1);
  return (
    <section className="card">
      <h2>Overview <small>click a disease</small></h2>
      <div className="dbars">
        {stats.map((s) => (
          <div key={s.d} className={`dbar ${disease === s.d ? 'sel' : ''}`} onClick={() => setDisease(disease === s.d ? null : s.d)}>
            <span className="dname">{s.d}</span>
            <span className="track">
              <span className="known" style={{ width: `${(s.known / max) * 100}%` }} title={`${s.known} known pairs`} />
              <span className="novel" style={{ width: `${(s.novel / max) * 100}%` }} title={`${s.novel} novel predicted pairs`} />
            </span>
            <span className="num">{s.novel}</span>
          </div>
        ))}
      </div>
      <div className="legend small">
        <span><i className="known" />known SL (score ≥ 0.5)</span>
        <span><i className="novel" />novel predictions (score ≥ 0.5)</span>
      </div>
      <h3>Score distribution {disease ? `· ${disease}` : '· all diseases'}</h3>
      <div className="hist">
        {hist.map((h, i) => (
          <div key={i} title={`${(i / 10).toFixed(1)}–${((i + 1) / 10).toFixed(1)}: ${h}`}>
            <span style={{ height: `${(h / hmax) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis"><span>0</span><span>score</span><span>1</span></div>
    </section>
  );
}

/** disease_overview_1 with primary gene selection. */
function GeneList({ predictions }: { predictions: PredictionRow[] }) {
  const { boot, disease, primaryGene, setPrimaryGene, setInspectGene } = useApp();
  const [q, setQ] = useState('');
  const rows = useMemo(() => {
    const genes = Object.entries(boot!.geneDiseases)
      .filter(([, ds]) => !disease || ds.includes(disease))
      .map(([g]) => g)
      .filter((g) => g.toLowerCase().includes(q.toLowerCase()));
    return genes
      .map((g) => {
        const mine = predictions.filter((p) => p.a === g);
        const novel = mine.filter((p) => p.status === 'novel');
        return { g, best: novel[0]?.score ?? 0, bestPartner: novel[0]?.b ?? '', nNovel: novel.filter((p) => p.score >= 0.5).length, nKnown: mine.filter((p) => p.status !== 'novel').length };
      })
      .sort((a, b) => b.best - a.best);
  }, [boot, disease, predictions, q]);
  return (
    <section className="card scroll">
      <h2>Genes {disease ? <small>in {disease}</small> : <small>all diseases</small>}</h2>
      <input placeholder="Filter genes…" value={q} onChange={(e) => setQ(e.target.value)} />
      <table className="table">
        <thead>
          <tr><th>Gene</th><th>Top novel partner</th><th title="novel partners with score ≥ 0.5">#novel</th><th title="known partners in top-20">#known</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.g} className={primaryGene === r.g ? 'sel' : ''} onClick={() => setPrimaryGene(r.g)}>
              <td><b>{r.g}</b> <a className="info" onClick={(e) => { e.stopPropagation(); setInspectGene(r.g); }}>ⓘ</a></td>
              <td><span className="hbar" style={{ width: `${r.best * 60}px` }} /> {r.bestPartner} <small>{fmt(r.best, 2)}</small></td>
              <td className="num">{r.nNovel}</td>
              <td className="num">{r.nKnown}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** partner_table_1 with partner selection. */
function PartnerTable({ predictions }: { predictions: PredictionRow[] }) {
  const { primaryGene, partnerGene, setPartnerGene, disease, setInspectGene } = useApp();
  const [hideTrain, setHideTrain] = useState(false);
  const [onlyDisease, setOnlyDisease] = useState(false);
  if (!primaryGene) return <section className="card"><h2>Partners</h2><div className="empty">Select a gene to see its ranked partners.</div></section>;
  const rows = predictions
    .filter((p) => p.a === primaryGene)
    .filter((p) => !hideTrain || p.status !== 'train')
    .filter((p) => !onlyDisease || !disease || p.diseases.includes(disease));
  return (
    <section className="card scroll">
      <h2>Predicted SL partners of {primaryGene}</h2>
      <div className="row small">
        <label><input type="checkbox" checked={hideTrain} onChange={(e) => setHideTrain(e.target.checked)} /> hide training pairs</label>
        {disease && <label><input type="checkbox" checked={onlyDisease} onChange={(e) => setOnlyDisease(e.target.checked)} /> only {disease}</label>}
      </div>
      <table className="table">
        <thead>
          <tr><th>#</th><th>Partner</th><th>Score</th><th>Status</th><th>Diseases</th><th>Paths</th></tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.b} className={partnerGene === p.b ? 'sel' : ''} onClick={() => setPartnerGene(p.b)}>
              <td className="num">{p.rank}</td>
              <td><b>{p.b}</b> <a className="info" onClick={(e) => { e.stopPropagation(); setInspectGene(p.b); }}>ⓘ</a></td>
              <td><span className="hbar" style={{ width: `${p.score * 60}px` }} /> {fmt(p.score, 3)}</td>
              <td><span className={`badge ${p.status}`}>{STATUS_LABEL[p.status]}</span></td>
              <td className="diseases">{p.diseases.map((d) => <span key={d} className={d === disease ? 'hl' : ''}>{d}</span>)}</td>
              <td className="num">{p.nPaths}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/** selected_paths_1* + interpretation_view_1 */
function Interpretation() {
  const { activeId, active, primaryGene, partnerGene, setSuspectPath, setTab } = useApp();
  const [paths, setPaths] = useState<InterpretivePath[] | null>(null);
  const [sel, setSel] = useState<InterpretivePath | null>(null);
  useEffect(() => {
    setSel(null);
    if (!primaryGene || !partnerGene || activeId == null) return setPaths(null);
    api.paths(activeId, primaryGene, partnerGene).then(setPaths);
  }, [activeId, primaryGene, partnerGene]);
  if (!primaryGene || !partnerGene) return <section className="card"><h2>Interpretation</h2><div className="empty">Select a partner to see why the model predicts the pair.</div></section>;
  const row = active?.predictions.find((p) => p.a === primaryGene && p.b === partnerGene);
  return (
    <section className="card">
      <h2>{primaryGene} × {partnerGene} {row && <small>score {fmt(row.score)} · rank {row.rank} · {STATUS_LABEL[row.status]}</small>}</h2>
      <Legend />
      {paths ? <PathGraph paths={paths} selected={sel} onSelect={setSel} width={520} /> : <div className="empty">Loading…</div>}
      {paths && <PathList paths={paths} selected={sel} onSelect={setSel} />}
      <div className="row">
        <button disabled={!sel} onClick={() => { setSuspectPath(sel); setTab('refine'); }}>
          Flag selected path as implausible → Refine
        </button>
      </div>
    </section>
  );
}
