// r1 — instruction record. Editing it and pressing Generate closes the process-1 loop ([human modify] → r1).
import { useState } from 'react';
import { BriefSchema, type Brief } from '../../shared/types.ts';

interface Props {
  brief: Brief;
  onChange: (b: Brief) => void;
  onGenerate: (b: Brief) => void;
  busy: boolean;
  hasMap: boolean;
}

function NumberField({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="num-field">
      <span>{label}</span>
      <input type="number" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function BriefForm({ brief, onChange, onGenerate, busy, hasMap }: Props) {
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Brief>(k: K, v: Brief[K]) => onChange({ ...brief, [k]: v });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = BriefSchema.safeParse(brief);
    if (!parsed.success) {
      setError(parsed.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`).join('; '));
      return;
    }
    setError(null);
    onGenerate(parsed.data);
  }

  return (
    <form className="brief" onSubmit={submit}>
      <h2>Brief</h2>
      <label>
        <span>Topic</span>
        <input value={brief.topic} placeholder="e.g. Making a small town more walkable" onChange={(e) => set('topic', e.target.value)} />
      </label>
      <label>
        <span>Context / constraints</span>
        <textarea
          rows={4}
          value={brief.context}
          placeholder="Who is it for, what matters, what to avoid…"
          onChange={(e) => set('context', e.target.value)}
        />
      </label>
      <div className="num-row">
        <NumberField label="Branches" value={brief.branches} min={2} max={8} onChange={(v) => set('branches', v)} />
        <NumberField label="Ideas / branch" value={brief.ideasPerBranch} min={2} max={5} onChange={(v) => set('ideasPerBranch', v)} />
        <NumberField label="Details / idea" value={brief.detailsPerIdea} min={1} max={3} onChange={(v) => set('detailsPerIdea', v)} />
      </div>
      {error && <div className="error">{error}</div>}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? 'Generating…' : hasMap ? 'Regenerate map from brief' : 'Generate map'}
      </button>
    </form>
  );
}
