import { useEffect, useRef, useState } from 'react';
import type { AppState, Comparison, Essay } from '../../shared/types';
import { api } from '../api';

interface Props {
  state: AppState;
  essay: Essay | null;
  benchmarking: boolean;
}

/** process 4: when an essay is viewed with an active baseline → [model_1 generate]~ comparison_1 */
export default function ComparisonPanel({ state, essay, benchmarking }: Props) {
  const baseline = state.essays.find((e) => e.id === state.baselineEssayId) ?? null;
  const [results, setResults] = useState<Record<string, Comparison>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const inflight = useRef(new Set<string>());

  const key = essay && baseline ? `${essay.id}|${baseline.id}` : null;
  const cached = key ? results[key] ?? state.comparisons.find((c) => `${c.essayId}|${c.baselineId}` === key) : undefined;

  const generate = async (regenerate: boolean) => {
    if (!essay || !baseline || !key || inflight.current.has(key)) return;
    inflight.current.add(key);
    setLoading((l) => ({ ...l, [key]: true }));
    setErrors((e) => ({ ...e, [key]: '' }));
    try {
      const c = await api.compare(essay.id, regenerate);
      setResults((r) => ({ ...r, [key]: c }));
    } catch (e: any) {
      setErrors((er) => ({ ...er, [key]: e.message }));
    } finally {
      inflight.current.delete(key);
      setLoading((l) => ({ ...l, [key]: false }));
    }
  };

  // Trigger: viewing an essay while a baseline is active.
  useEffect(() => {
    if (key && essay!.id !== baseline!.id && !cached && !errors[key]) generate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!essay) return null;
  if (!baseline)
    return <p className="muted">No baseline selected. Open a reference essay and click “Set as baseline” to get a comparative analysis.</p>;
  if (essay.id === baseline.id) return <p className="muted">This essay is the baseline. Open another essay to compare it against “{baseline.title}”.</p>;

  return (
    <div className="comparison">
      <p className="small muted">
        Advisory comparison of <strong>{essay.title}</strong> against baseline <strong>{baseline.title}</strong>. AI-generated — use as a cue, not a verdict.
      </p>
      {benchmarking && <p className="small muted">Benchmark updating…</p>}
      {key && loading[key] && (
        <p className="spinner-text">
          <span className="spinner" /> Generating comparison…
        </p>
      )}
      {key && errors[key] && <p className="error-text">{errors[key]}</p>}
      {cached && (
        <>
          <p>{cached.summary}</p>
          <h4 className="pos">Strengths relative to baseline</h4>
          <ul>{cached.strengths.map((s, i) => <li key={i}>{s}</li>)}</ul>
          <h4 className="neg">Weaknesses relative to baseline</h4>
          <ul>{cached.weaknesses.map((s, i) => <li key={i}>{s}</li>)}</ul>
        </>
      )}
      <button className="ghost" disabled={!!(key && loading[key])} onClick={() => generate(true)}>
        Regenerate comparison
      </button>
    </div>
  );
}
