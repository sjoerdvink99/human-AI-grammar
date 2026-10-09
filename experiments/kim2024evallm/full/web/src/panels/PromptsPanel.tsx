import { useApp } from '../App';
import type { PromptTemplate } from '../../../shared/types';

export const MODEL_OPTIONS = ['haiku', 'sonnet', 'opus'];

export function ModelSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {MODEL_OPTIONS.map((m) => (
        <option key={m} value={m}>
          {m}
        </option>
      ))}
    </select>
  );
}

/** Process 1, human specify / human modify: prompt_templates and evaluation_settings. */
export function PromptsPanel({ onRun, running, hasRuns }: { onRun: () => void; running: boolean; hasRuns: boolean }) {
  const { editable, update } = useApp();
  const setTemplate = (id: PromptTemplate['id'], p: Partial<PromptTemplate>) =>
    update({ promptTemplates: editable.promptTemplates.map((t) => (t.id === id ? { ...t, ...p } : t)) });
  const s = editable.evaluationSettings;
  const setS = (p: Partial<typeof s>) => update({ evaluationSettings: { ...s, ...p } });

  return (
    <section className="card">
      <div className="two-col">
        {editable.promptTemplates.map((t) => (
          <div key={t.id} className={`prompt prompt-${t.id}`}>
            <div className="row">
              <span className={`pill pill-${t.id}`}>{t.id}</span>
              <input className="prompt-name" value={t.name} onChange={(e) => setTemplate(t.id, { name: e.target.value })} />
            </div>
            <textarea rows={6} value={t.text} onChange={(e) => setTemplate(t.id, { text: e.target.value })} spellCheck={false} />
            {!t.text.includes('{{input}}') && <div className="small muted">No {'{{input}}'} placeholder — the input will be appended.</div>}
          </div>
        ))}
      </div>
      <div className="row wrap settings">
        <label>
          Generator <ModelSelect value={s.generatorModel} onChange={(v) => setS({ generatorModel: v })} />
        </label>
        <label>
          Evaluator <ModelSelect value={s.evaluatorModel} onChange={(v) => setS({ evaluatorModel: v })} />
        </label>
        <label>
          Trials
          <input type="number" className="num" min={1} max={5} value={s.trials} onChange={(e) => setS({ trials: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })} />
        </label>
        <div className="spacer" />
        <span className="small muted">
          {editable.sampledInputIds.length} inputs × {editable.criteria.length} criteria
        </span>
        <button className="primary" disabled={running} onClick={onRun}>
          {running ? 'Running…' : hasRuns ? 'Run again' : 'Generate & evaluate'}
        </button>
      </div>
    </section>
  );
}
