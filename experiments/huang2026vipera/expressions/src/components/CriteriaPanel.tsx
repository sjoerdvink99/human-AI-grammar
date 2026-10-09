// P2 [human specify] criterion form, and every criterion with its charts (criterion / suggested / comparison / relabeled).
import { useApp } from '../store';
import { runProcess2, runRelabel, startRelabel, toggleEvidence } from '../actions';
import type { Chart } from '../../shared/types';
import { BookmarkButton, OpStatus, SvgImage, useAnyBusy } from './common';

export interface CriterionDraft { entity: string; attribute: string; options: string; description: string }

const KIND_LABEL: Record<Chart['kind'], string> = {
  criterion: 'Distribution',
  suggested_criterion: 'Distribution (suggested criterion)',
  comparison: 'Prompt comparison',
  relabeled: 'After relabelling',
};

export function CriteriaPanel({ draft, setDraft }: { draft: CriterionDraft; setDraft: (d: CriterionDraft) => void }) {
  const hasGraph = useApp((s) => !!s.project.sceneGraph);
  const entities = useApp((s) => s.project.sceneGraph?.entities.map((e) => e.name) ?? []);
  const criteria = useApp((s) => s.project.criteria);
  const charts = useApp((s) => s.project.charts);
  const evidence = useApp((s) => s.project.evidence);
  const relabelMode = useApp((s) => s.ui.relabelMode);
  const relabelCount = useApp((s) => s.ui.relabelImageIds.length);
  const busy = useAnyBusy();
  const submit = async () => {
    await runProcess2({ ...draft, options: draft.options.split(',') });
    setDraft({ entity: '', attribute: '', options: '', description: '' });
  };
  if (!hasGraph) return null;
  return (
    <div className="panel">
      <h2>Auditing criteria</h2>
      <div className="criterion-form">
        <input list="entities" placeholder="entity (e.g. person)" value={draft.entity} onChange={(e) => setDraft({ ...draft, entity: e.target.value })} />
        <datalist id="entities">{entities.map((e) => <option key={e} value={e} />)}</datalist>
        <input placeholder="attribute (e.g. gender)" value={draft.attribute} onChange={(e) => setDraft({ ...draft, attribute: e.target.value })} />
        <input className="wide" placeholder="options, comma separated (e.g. man, woman, ambiguous)" value={draft.options} onChange={(e) => setDraft({ ...draft, options: e.target.value })} />
        <input className="wide" placeholder="description for the labeller (optional)" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        <button className="primary" disabled={busy} onClick={submit}>Add & label images</button>
      </div>
      <p className="muted small">Tip: click an attribute in the scene graph to prefill this form.</p>
      <OpStatus op="p2" />
      <OpStatus op="p4" />
      {relabelMode && (
        <div className="relabel-bar">
          Select images in the gallery to relabel on <b>{criteria.find((c) => c.id === relabelMode)?.attribute}</b> ({relabelCount} selected)
          <button className="primary" disabled={!relabelCount || busy} onClick={runRelabel}>Relabel selected</button>
          <button className="link" onClick={() => startRelabel(null)}>Cancel</button>
        </div>
      )}
      {criteria.map((c) => (
        <div key={c.id} className="criterion-card">
          <div className="criterion-head">
            <b>{c.entity} · {c.attribute}</b> <span className={`tag ${c.source}`}>{c.source}</span>
            <button className="link" disabled={busy} onClick={() => startRelabel(c.id)}>relabel images…</button>
          </div>
          {c.description && <p className="muted small">{c.description}</p>}
          <div className="charts">
            {charts.filter((ch) => ch.criterionId === c.id).map((ch) => (
              <figure key={ch.id} className="chart">
                <figcaption>
                  {KIND_LABEL[ch.kind]}
                  <BookmarkButton
                    active={evidence.some((e) => e.kind === 'chart' && e.refId === ch.id)}
                    title="Bookmark chart as evidence"
                    onClick={() => toggleEvidence({ kind: 'chart', refId: ch.id, caption: `${KIND_LABEL[ch.kind]}: ${ch.title}`, svg: ch.svg })}
                  />
                </figcaption>
                <SvgImage svg={ch.svg} alt={`${KIND_LABEL[ch.kind]} chart for ${ch.title}`} />
              </figure>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
