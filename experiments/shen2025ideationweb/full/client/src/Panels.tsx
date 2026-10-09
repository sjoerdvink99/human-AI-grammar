import { useEffect, useState } from 'react';
import { OFBS_FIELDS, type Edge, type FinalSolution, type Idea, type IdeaMap, type OFBS } from '../../shared/types.ts';
import { inCreationOrder } from '../../shared/graph.ts';

export function IdeaCard({ idea, highlight, onClick, children }: { idea: Idea; highlight?: boolean; onClick?: () => void; children?: React.ReactNode }) {
  return (
    <div className={`card ${idea.origin} ${highlight ? 'hl' : ''} ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <div className="node-head">
        <span className="badge">#{idea.order}</span>
        <span className={`origin ${idea.origin}`}>{idea.origin === 'ai' ? 'AI' : 'Human'}</span>
        <span className="kind">{idea.kind}</span>
      </div>
      <dl>
        {OFBS_FIELDS.map((f) => (
          <div key={f}><dt className={`f-${f}`}>{f}</dt><dd>{idea[f]}</dd></div>
        ))}
      </dl>
      {children}
    </div>
  );
}

/** Process 6, overview_view: all ideas in creation order. */
export function OverviewPanel({ map, onFocus }: { map: IdeaMap; onFocus: (id: string) => void }) {
  const ideas = inCreationOrder(map);
  const ai = ideas.filter((i) => i.origin === 'ai').length;
  return (
    <div className="panel-body">
      <h2>All ideas <span className="muted">({ideas.length}: {ai} AI, {ideas.length - ai} human)</span></h2>
      <p className="muted small">In creation order. Click an idea to see its path.</p>
      {ideas.map((i) => {
        const inc = map.edges.find((e) => e.target === i.id);
        const src = inc && map.ideas.find((x) => x.id === inc.source);
        return (
          <IdeaCard key={i.id} idea={i} onClick={() => onFocus(i.id)}>
            {src && <div className="derived-from">derived from #{src.order} at d {inc!.distance.toFixed(2)}{inc!.distanceKind === 'computed' ? ' (computed)' : ''}</div>}
          </IdeaCard>
        );
      })}
    </div>
  );
}

/** Process 7, focus_view: ordered history of focused_path with the focused idea highlighted. */
export function FocusPanel({ path, focusedId, onFocus, onChoose, isFinalSource }: {
  path: { ideas: Idea[]; edges: Edge[] };
  focusedId: string;
  onFocus: (id: string) => void;
  onChoose: () => void;
  isFinalSource: boolean;
}) {
  return (
    <div className="panel-body">
      <h2>Ideation path <span className="muted">({path.ideas.length} step{path.ideas.length > 1 ? 's' : ''})</span></h2>
      <div className="path">
        {path.ideas.map((i, k) => (
          <div key={i.id}>
            {k > 0 && (
              <div className="path-step">
                ↓ {path.edges[k - 1].distanceKind === 'computed' ? 'human reasoning' : 'AI analogy'} · distance {path.edges[k - 1].distance.toFixed(2)}
              </div>
            )}
            <IdeaCard idea={i} highlight={i.id === focusedId} onClick={i.id === focusedId ? undefined : () => onFocus(i.id)} />
          </div>
        ))}
      </div>
      <button className="primary wide" onClick={onChoose}>
        {isFinalSource ? '★ Chosen as final concept — choose again' : '★ Choose as final concept'}
      </button>
    </div>
  );
}

/** Process 9: human modify of final_solution, drawing on other explored ideas. Earlier versions kept. */
export function FinalPanel({ versions, map, onSave, onFocus }: {
  versions: FinalSolution[];
  map: IdeaMap;
  onSave: (v: OFBS & { notes: string }) => Promise<void>;
  onFocus: (id: string) => void;
}) {
  const latest = versions.at(-1)!;
  const [draft, setDraft] = useState<OFBS & { notes: string }>(latest);
  const [viewVersion, setViewVersion] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(latest), [latest.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = OFBS_FIELDS.some((f) => draft[f] !== latest[f]) || draft.notes !== latest.notes;
  const source = map.ideas.find((i) => i.id === latest.sourceIdeaId);
  const others = inCreationOrder(map).filter((i) => i.id !== latest.sourceIdeaId);
  const shown = viewVersion != null ? versions.find((v) => v.version === viewVersion) : null;

  const borrow = (f: keyof OFBS, text: string) =>
    setDraft((d) => ({ ...d, [f]: d[f].trim() ? `${d[f].trim()} ${text}` : text }));

  return (
    <div className="panel-body">
      <h2>Final concept <span className="muted">v{latest.version}</span></h2>
      {source && (
        <p className="muted small">Started from <a onClick={() => onFocus(source.id)}>#{source.order} {source.object.slice(0, 50)}</a></p>
      )}
      <div className="final-form">
        {OFBS_FIELDS.map((f) => (
          <label key={f}>
            <span className={`field-tag f-${f}`}>{f}</span>
            <textarea rows={3} value={draft[f]} onChange={(e) => setDraft({ ...draft, [f]: e.target.value })} />
          </label>
        ))}
        <label>
          <span className="field-tag">notes</span>
          <textarea rows={2} placeholder="Rationale, open questions…" value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
        </label>
        <div className="row">
          <button className="primary" disabled={!dirty || saving || OFBS_FIELDS.some((f) => !draft[f].trim())}
            onClick={async () => { setSaving(true); try { await onSave(draft); } finally { setSaving(false); } }}>
            {saving ? 'Saving…' : `Save as v${latest.version + 1}`}
          </button>
          <button disabled={!dirty} onClick={() => setDraft(latest)}>Discard changes</button>
        </div>
      </div>

      <h3>Versions</h3>
      <div className="versions">
        {versions.map((v) => (
          <button key={v.version} className={viewVersion === v.version ? 'on' : ''} onClick={() => setViewVersion(viewVersion === v.version ? null : v.version)}>
            v{v.version}
          </button>
        ))}
      </div>
      {shown && (
        <div className="card version-view">
          <dl>{OFBS_FIELDS.map((f) => <div key={f}><dt className={`f-${f}`}>{f}</dt><dd>{shown[f]}</dd></div>)}</dl>
          {shown.notes && <p className="small">{shown.notes}</p>}
          <button onClick={() => setDraft({ ...shown })}>Load v{shown.version} into editor</button>
        </div>
      )}

      <h3>Borrow from other ideas</h3>
      <p className="muted small">Click + to append that element to the matching field of the final concept.</p>
      {others.map((i) => (
        <div key={i.id} className={`card ${i.origin} borrow`}>
          <div className="node-head"><span className="badge">#{i.order}</span><span className={`origin ${i.origin}`}>{i.origin === 'ai' ? 'AI' : 'Human'}</span></div>
          <dl>
            {OFBS_FIELDS.map((f) => (
              <div key={f}>
                <dt className={`f-${f}`}>{f}</dt>
                <dd>{i[f]} <button className="icon add" title={`Add to ${f}`} onClick={() => borrow(f, i[f])}>+</button></dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
