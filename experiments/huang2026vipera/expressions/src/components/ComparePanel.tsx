// Process 5: prompt suggestions → [human select] prompt_2 → images_2 → comparison labels/charts.
import { useState } from 'react';
import { useApp } from '../store';
import { runComparePrompt, runSuggestPrompts, runUpdateComparison } from '../actions';
import { OpStatus, useAnyBusy } from './common';

export function ComparePanel() {
  const prompts = useApp((s) => s.project.prompts);
  const suggestions = useApp((s) => s.project.promptSuggestions);
  const criteria = useApp((s) => s.project.criteria);
  const charts = useApp((s) => s.project.charts);
  const hasImages2 = useApp((s) => s.project.images.some((i) => i.set === 'images_2'));
  const busy = useAnyBusy();
  const [chosen, setChosen] = useState(prompts[1] ?? '');
  const missing = criteria.filter((c) => !charts.some((ch) => ch.id === `comparison_${c.id}`)).length;
  return (
    <div className="panel">
      <h2>Compare prompts</h2>
      <p className="small">Audited prompt: <q>{prompts[0]}</q></p>
      {!criteria.length && <p className="muted small">Add at least one criterion first — suggestions target your criteria.</p>}
      <button disabled={busy || !criteria.length} onClick={runSuggestPrompts}>{suggestions.length ? 'Suggest other prompts' : 'Suggest comparison prompts'}</button>
      <OpStatus op="p5" />
      <div className="prompt-suggestions">
        {suggestions.map((p) => (
          <button key={p} className={`topic ${p === chosen ? 'on' : ''}`} onClick={() => setChosen(p)}>{p}</button>
        ))}
      </div>
      <label className="block small">Comparison prompt (pick above or edit)
        <textarea rows={2} value={chosen} onChange={(e) => setChosen(e.target.value)} />
      </label>
      <button className="primary" disabled={busy || !chosen.trim()} onClick={() => runComparePrompt(chosen)}>
        {hasImages2 ? 'Regenerate comparison set' : 'Generate comparison set'}
      </button>
      {hasImages2 && missing > 0 && (
        <p className="small">
          {missing} criteria have no comparison yet. <button className="link" disabled={busy} onClick={runUpdateComparison}>Label comparison images</button>
        </p>
      )}
      {hasImages2 && <p className="muted small">Comparison charts appear under each criterion.</p>}
    </div>
  );
}
