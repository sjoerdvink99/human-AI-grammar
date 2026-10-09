import { useMemo, useState } from 'react';
import type { Row } from '../../shared/dataset.ts';
import { graphToRegex, isUnconstrained, type ConstraintGraph } from '../../shared/constraints.ts';
import { RANGE_FIELDS, buildRangeInputs, type FieldRanges } from '../../shared/tools.ts';
import type { Generation } from '../../shared/types.ts';
import * as api from '../api.ts';
import { RecordCard } from './DatasetTable.tsx';
import { GenerationCard } from './ForecastPanel.tsx';

const CAP = 12;

/** Process 6: [human specify] field_ranges → [tool execute] range_inputs → [model_1 generate]~. */
export function RangePanel({ base, graph }: { base: Row; graph: ConstraintGraph }) {
  const [ranges, setRanges] = useState<FieldRanges>({});
  const [results, setResults] = useState<Generation[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const regex = graphToRegex(graph);
  const disabled = isUnconstrained(graph) || regex === null;

  // [tool execute]
  const built = useMemo(() => buildRangeInputs(base, ranges, CAP), [base, ranges]);
  const varied = Object.entries(ranges).filter(([, v]) => v.length).map(([f]) => f);

  const toggle = (field: string, value: string) =>
    setRanges((r) => {
      const cur = r[field] ?? [];
      return { ...r, [field]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value] };
    });

  async function run() {
    setLoading(true);
    setErr('');
    try {
      setResults(await api.generateBatch(built.rows, graph));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="panel-stack">
      <section>
        <h3>Range-based forecast</h3>
        <p className="muted">Choose values for input fields; records are built from every combination (other fields from the base record).</p>
        <div className="small">Base record:</div>
        <RecordCard row={base} />
        <div className="ranges">
          {RANGE_FIELDS.map((f) => (
            <fieldset key={f.name}>
              <legend>{f.name}</legend>
              {f.values.map((v) => (
                <label key={v || '(none)'}>
                  <input type="checkbox" checked={(ranges[f.name] ?? []).includes(v)} onChange={() => toggle(f.name, v)} /> {v || '(empty)'}
                </label>
              ))}
            </fieldset>
          ))}
        </div>
        <div className="row">
          <span>
            {built.total} combination{built.total === 1 ? '' : 's'}
            {built.total > CAP ? ` — ${CAP} evenly spaced ones will be used` : ''}
          </span>
          <button className="primary" disabled={disabled || loading || varied.length === 0} onClick={run}>
            {loading ? 'Generating…' : 'Generate for these inputs'}
          </button>
          <button onClick={() => { setRanges({}); setResults(null); }}>Clear</button>
        </div>
        {disabled && <p className="muted">Define a constraint graph first.</p>}
        {err && <p className="error">{err}</p>}
      </section>
      {results && (
        <section>
          <p className="small">
            under <code>{regex}</code>
          </p>
          <table className="range-results">
            <thead>
              <tr>
                {varied.map((f) => (
                  <th key={f}>{f}</th>
                ))}
                <th>description</th>
              </tr>
            </thead>
            <tbody>
              {results.map((g, i) => (
                <tr key={i}>
                  {varied.map((f) => (
                    <td key={f}>{g.input[f] || '–'}</td>
                  ))}
                  <td>
                    <GenerationCard g={g} showRecord={false} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
