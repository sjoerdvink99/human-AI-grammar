// P1: [human specify] association_settings → [model_2 generate]~ association_candidates → [model_2 select] associations
//     → [human select] association
import { useState } from 'react';
import { AssocCard, Field, Segmented, Status, useBusy } from '../components/common';
import { chooseAssociation, generateAssociations } from '../flow';
import { useStore } from '../store';
import type { AssociationSettings } from '../types';

export function AssociateStage() {
  const { foundObject, associationSettings: st, associationCandidates, associations, association, set } = useStore();
  const busy = useBusy('associations');
  const [showAll, setShowAll] = useState(false);
  const upd = (p: Partial<AssociationSettings>) => set({ associationSettings: { ...st, ...p } });
  if (!foundObject) return null;
  const keptIds = new Set(associations.map((a) => a.id));

  return (
    <section className="stage">
      <header>
        <h2>What could the {foundObject.label} become?</h2>
        <p className="hint">Set what kind of associations you want, then pick one.</p>
      </header>
      <div className="row top">
        <div className="checker small"><img src={foundObject.dataUrl} alt="" /></div>
        <form className="panel form" onSubmit={(e) => { e.preventDefault(); generateAssociations(); }}>
          <Field label="Based on"><Segmented value={st.basis} options={['any', 'shape', 'function', 'meaning'] as const} onChange={(basis) => upd({ basis })} /></Field>
          <Field label="Theme (optional)"><input value={st.theme} placeholder="e.g. ocean, space, kitchen" onChange={(e) => upd({ theme: e.target.value })} /></Field>
          <Field label="How many to keep"><input type="number" min={2} max={10} value={st.count} onChange={(e) => upd({ count: Math.max(2, Math.min(10, +e.target.value || 6)) })} /></Field>
          <button className="primary" disabled={busy}>{associations.length ? 'Regenerate' : 'Generate associations'}</button>
          <Status k="associations" />
        </form>
      </div>
      {associations.length > 0 && (
        <>
          <div className="grid">
            {associations.map((a) => <AssocCard key={a.id} a={a} selected={association?.id === a.id} onClick={() => chooseAssociation(a)} />)}
          </div>
          <button className="link" onClick={() => setShowAll(!showAll)}>{showAll ? 'Hide' : 'Show'} all {associationCandidates.length} generated candidates</button>
          {showAll && <div className="grid compact">{associationCandidates.map((a) => <AssocCard key={a.id} a={a} dim={!keptIds.has(a.id)} />)}</div>}
        </>
      )}
      {busy && associationCandidates.length > 0 && associations.length === 0 && (
        <div className="grid compact">{associationCandidates.map((a) => <AssocCard key={a.id} a={a} dim />)}</div>
      )}
      {association && (
        <div className="footer-bar">
          <span>Chosen: <strong>{association.concept}</strong></span>
          <button className="primary" onClick={() => set({ stage: 2 })}>Describe the drawing →</button>
        </div>
      )}
    </section>
  );
}
