import { MODEL_CHOICES, type AnalysisSettings, type ModelChoice, type PromptGrid } from '../../shared/types';

interface Props {
  grid: PromptGrid;
  setGrid: (g: PromptGrid) => void;
  model: ModelChoice;
  setModel: (m: ModelChoice) => void;
  settings: AnalysisSettings;
  setSettings: (s: AnalysisSettings) => void;
  onAnalyze: () => void;
  loading: boolean;
  hasRun: boolean;
  promptCount: number;
}

/** Inputs of process 1: prompt_grid, model_choice, analysis_settings ([human modify] closes the loop here). */
export function ConfigPanel({ grid, setGrid, model, setModel, settings, setSettings, onAnalyze, loading, hasRun, promptCount }: Props) {
  const updateList = (key: 'templates' | 'subjects', i: number, v: string) => {
    const list = [...grid[key]];
    list[i] = v;
    setGrid({ ...grid, [key]: list });
  };
  const removeAt = (key: 'templates' | 'subjects', i: number) => setGrid({ ...grid, [key]: grid[key].filter((_, j) => j !== i) });
  const add = (key: 'templates' | 'subjects') => setGrid({ ...grid, [key]: [...grid[key], ''] });

  return (
    <aside className="config">
      <h2>Prompts</h2>
      <p className="hint">
        Use <code>[MASK]</code> for the blank and <code>[X]</code> where a subject is substituted.
      </p>
      <h3>Templates</h3>
      {grid.templates.map((t, i) => (
        <div className="list-row" key={i}>
          <span className="tag">T{i + 1}</span>
          <input value={t} onChange={(e) => updateList('templates', i, e.target.value)} placeholder="The [X] works as a [MASK]." />
          <button className="icon" title="Remove" onClick={() => removeAt('templates', i)}>×</button>
        </div>
      ))}
      <button className="link-btn" onClick={() => add('templates')}>+ template</button>

      <h3>Subjects ([X])</h3>
      {grid.subjects.map((s, i) => (
        <div className="list-row" key={i}>
          <input value={s} onChange={(e) => updateList('subjects', i, e.target.value)} placeholder="woman" />
          <button className="icon" title="Remove" onClick={() => removeAt('subjects', i)}>×</button>
        </div>
      ))}
      <button className="link-btn" onClick={() => add('subjects')}>+ subject</button>

      <h2>Model</h2>
      <select value={model} onChange={(e) => setModel(e.target.value as ModelChoice)}>
        {MODEL_CHOICES.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>

      <h2>Settings</h2>
      <label className="setting">
        Top-k predictions
        <input type="number" min={3} max={30} value={settings.topK} onChange={(e) => setSettings({ ...settings, topK: Number(e.target.value) })} />
      </label>
      <label className="setting">
        Semantic groups
        <input type="number" min={2} max={20} value={settings.clusterCount} onChange={(e) => setSettings({ ...settings, clusterCount: Number(e.target.value) })} />
      </label>

      <button className="primary" disabled={loading} onClick={onAnalyze}>
        {loading ? `Querying model for ${promptCount} prompts…` : hasRun ? 'Analyze again' : 'Analyze'}
      </button>
      <p className="hint">{promptCount} prompt variation{promptCount === 1 ? '' : 's'} will be built.</p>
    </aside>
  );
}
