import { useState } from 'react';
import { applyConstraints } from '../../shared/constraints.ts';
import { useStore } from '../store.ts';
import { ConstraintEditor } from './ConstraintEditor.tsx';

/**
 * Process 5: revised_filters → [tool modify] → monophonic_samples_3.
 * Applies new pitch constraints to the current collection without calling the models again.
 * The previous version is kept so the change can be reverted.
 */
export function AdjustPanel() {
  const { revisedFilters, samples, activeSessions, sampleHistory, set } = useStore();
  const [msg, setMsg] = useState('');
  const inCollection = samples.filter((s) => activeSessions.includes(s.session));

  const apply = () => {
    let moved = 0;
    const next = samples.map((s) => {
      if (!activeSessions.includes(s.session)) return s;
      const r = applyConstraints(s.notes, revisedFilters);
      moved += r.moved;
      return { ...s, notes: r.notes, version: s.version + 1, movedNotes: s.movedNotes + r.moved };
    });
    set((st) => ({ sampleHistory: [...st.sampleHistory, st.samples].slice(-10), samples: next }));
    setMsg(`${moved} notes moved in ${inCollection.length} samples.`);
  };

  const revert = () => {
    set((st) => ({ samples: st.sampleHistory[st.sampleHistory.length - 1], sampleHistory: st.sampleHistory.slice(0, -1) }));
    setMsg('Reverted to the previous version.');
  };

  return (
    <div className="adjust-panel">
      <p className="muted small">Change the allowed pitches and move violating notes in the existing samples — no new model calls.</p>
      <ConstraintEditor value={revisedFilters} onChange={(v) => set({ revisedFilters: v })} />
      <div className="row">
        <button className="primary" disabled={!inCollection.length || !revisedFilters.allowedPitchClasses.length} onClick={apply}>
          Apply to {inCollection.length} samples
        </button>
        <button disabled={!sampleHistory.length} onClick={revert}>
          Revert ({sampleHistory.length})
        </button>
      </div>
      {msg && <p className="muted small">{msg}</p>}
    </div>
  );
}
