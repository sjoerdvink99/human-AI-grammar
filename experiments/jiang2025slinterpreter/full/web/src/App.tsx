import { useEffect, useState } from 'react';
import { api, DESCRIPTION_AXES, type GeneInfo } from './api.ts';
import { useApp, type Tab } from './state.tsx';
import { Compare } from './views/Compare.tsx';
import { Explore } from './views/Explore.tsx';
import { Prepare } from './views/Prepare.tsx';
import { Refine } from './views/Refine.tsx';

const TABS: { key: Tab; label: string }[] = [
  { key: 'prepare', label: '1 · Prepare & predict' },
  { key: 'explore', label: '2 · Explore pairs' },
  { key: 'refine', label: '3 · Refine & retrain' },
  { key: 'compare', label: '4 · Compare genes' },
];

export function App() {
  const { tab, setTab, boot, activeId, setActive, disease, primaryGene, partnerGene } = useApp();
  return (
    <div className="app">
      <header>
        <h1>System X <span>synthetic lethality explorer</span></h1>
        <nav>
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? 'active' : ''} disabled={t.key !== 'prepare' && !boot?.ready} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="crumbs">
          {disease && <span>{disease}</span>}
          {primaryGene && <span>{primaryGene}</span>}
          {partnerGene && <span>× {partnerGene}</span>}
        </div>
        {boot?.ready && (
          <label className="version">
            Model{' '}
            <select value={activeId ?? ''} onChange={(e) => setActive(Number(e.target.value))}>
              {boot.versions.map((v) => (
                <option key={v.id} value={v.id}>v{v.id} {v.parentId ? `(from v${v.parentId})` : '(initial)'}</option>
              ))}
            </select>
          </label>
        )}
      </header>
      <main>
        {tab === 'prepare' && <Prepare />}
        {tab === 'explore' && <Explore />}
        {tab === 'refine' && <Refine />}
        {tab === 'compare' && <Compare />}
      </main>
      <GeneInspector />
    </div>
  );
}

function GeneInspector() {
  const { inspectGene, setInspectGene } = useApp();
  const [info, setInfo] = useState<GeneInfo | null>(null);
  useEffect(() => {
    setInfo(null);
    if (inspectGene) api.gene(inspectGene).then(setInfo);
  }, [inspectGene]);
  if (!inspectGene) return null;
  return (
    <div className="modal" onClick={() => setInspectGene(null)}>
      <div className="modal-body" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={() => setInspectGene(null)}>×</button>
        <h2>{inspectGene}</h2>
        {!info && <div className="empty">Loading…</div>}
        {info && (
          <>
            <p>{info.description}</p>
            <p><b>Diseases:</b> {info.diseases.join(', ')}</p>
            <p><b>Known SL partners:</b> {info.knownPartners.join(', ') || '—'}</p>
            {info.descriptionFeatures && (
              <>
                <h3>Description features (model_1)</h3>
                <div className="axes">
                  {info.descriptionFeatures.map((v, i) => (
                    <div key={i}><span>{DESCRIPTION_AXES[i]}</span><span className="track"><span style={{ width: `${v * 100}%` }} /></span></div>
                  ))}
                </div>
              </>
            )}
            <h3>Sequence <small>{info.sequence.length} nt</small></h3>
            <pre className="seq">{info.sequence.slice(0, 240)}…</pre>
          </>
        )}
      </div>
    </div>
  );
}
