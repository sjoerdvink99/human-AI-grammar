// Process 8 (specify r19 + r20, model_3 generate) and Process 15 (modify r19).
import { useState } from 'react';
import type { Store } from '../state';
import { runGeneration, runMapAnalysis } from '../flows';
import { Section, Spinner, type Runner } from '../ui';
import { STYLES, BACKGROUNDS } from '../../shared/types';

export function GeneratePanel({ store, runner, setStage }: { store: Store; runner: Runner; setStage: (s: string) => void }) {
  const { state: s, update } = store;
  const [pending, setPending] = useState(0);
  const set = (patch: Partial<typeof s.settings>) => update((cur) => ({ settings: { ...cur.settings, ...patch } }));
  const generate = () => runner.run('generate', async () => {
    try { await runGeneration(store, setPending); }
    finally { await runner.run('analysis', () => runMapAnalysis(store, setStage)); }
  });
  return (
    <Section step="3" title="Generate">
      <label className="field"><span>Avoid (negative prompt)</span>
        <input value={s.negative} placeholder="e.g. text, people, clutter" onChange={(e) => update(() => ({ negative: e.target.value }))} />
      </label>
      <div className="settings">
        <label>Images <input type="number" min={1} max={8} value={s.settings.count} onChange={(e) => set({ count: Math.max(1, Math.min(8, Number(e.target.value) || 1)) })} /></label>
        <label>Style <select value={s.settings.style} onChange={(e) => set({ style: e.target.value })}>{STYLES.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label>Background <select value={s.settings.background} onChange={(e) => set({ background: e.target.value })}>{BACKGROUNDS.map((x) => <option key={x}>{x}</option>)}</select></label>
      </div>
      <button className="primary" disabled={runner.busy.generate || !s.prompt.trim()} onClick={generate}>
        {runner.busy.generate ? <Spinner label={pending ? ` generating (${pending} left)` : ' analyzing'} /> : `Generate ${s.settings.count} image${s.settings.count > 1 ? 's' : ''}`}
      </button>
    </Section>
  );
}
