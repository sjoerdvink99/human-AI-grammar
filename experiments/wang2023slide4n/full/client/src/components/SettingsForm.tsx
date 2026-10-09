import type { DetailLevel, PipelineEvent, SlideSettings } from '../../../shared/types';

// slide_settings_1 (instruction record) — process 2 [human specify].
interface Props {
  settings: SlideSettings;
  onChange: (s: SlideSettings) => void;
  selectedCount: number;
  busy: boolean;
  events: PipelineEvent[];
  error: string | null;
  onGenerate: () => void;
  onCancel: () => void;
}

const DETAILS: { id: DetailLevel; label: string }[] = [
  { id: 'brief', label: 'Brief' },
  { id: 'standard', label: 'Standard' },
  { id: 'detailed', label: 'Detailed' },
];

export default function SettingsForm({ settings, onChange, selectedCount, busy, events, error, onGenerate, onCancel }: Props) {
  // fold start/done/error events into one row per step
  const steps = new Map<string, PipelineEvent>();
  events.forEach((e) => steps.set(e.step, e));

  return (
    <div className="settings">
      <div className="panel-title">AI-assisted slide</div>
      <label className="field">
        <span>Slide topic (optional)</span>
        <input
          value={settings.topic}
          placeholder="e.g. what drives house prices"
          onChange={(e) => onChange({ ...settings, topic: e.target.value })}
        />
      </label>
      <label className="field inline">
        <input type="checkbox" checked={settings.mergeCells} onChange={(e) => onChange({ ...settings, mergeCells: e.target.checked })} />
        <span>Merge related cells automatically</span>
      </label>
      <div className="field">
        <span>Level of detail</span>
        <div className="segmented" role="radiogroup">
          {DETAILS.map((d) => (
            <button
              key={d.id}
              role="radio"
              aria-checked={settings.detail === d.id}
              className={settings.detail === d.id ? 'on' : ''}
              onClick={() => onChange({ ...settings, detail: d.id })}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>
      <div className="row">
        <button className="primary" disabled={busy || selectedCount === 0} onClick={onGenerate}>
          {busy ? 'Generating…' : `Generate slide from ${selectedCount} cell${selectedCount === 1 ? '' : 's'}`}
        </button>
        {busy && <button onClick={onCancel}>Cancel</button>}
      </div>
      {selectedCount === 0 && <p className="hint">Select cells in the overview or the notebook first.</p>}
      {steps.size > 0 && (
        <ol className="steps">
          {[...steps.values()].map((s) => (
            <li key={s.step} className={s.status}>
              <span className="icon">{s.status === 'start' ? <span className="spinner" /> : s.status === 'done' ? '✓' : '✕'}</span>
              <span className="step-text">
                {s.step}
                {s.status === 'done' && typeof s.detail === 'string' && s.detail && <em> — “{s.detail}”</em>}
                {s.status === 'error' && <em className="err"> — {s.message}</em>}
              </span>
            </li>
          ))}
        </ol>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
