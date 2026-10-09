// r12 / r29 (artifact formal*): executed programs with their outputs per example input.
import type { Run } from '../../shared/types.ts';
import { Code } from './Code.tsx';

export function RunsTable({ runs, onReseed }: { runs: Run[]; onReseed?: (run: Run) => void }) {
  if (!runs.length) return <p className="hint">No runs yet.</p>;
  const inputs = runs[0].results.map((r) => r.input);
  // majority output per example, to flag divergent results
  const majority = inputs.map((_, i) => {
    const counts = new Map<string, number>();
    for (const run of runs) {
      const r = run.results[i];
      const key = r?.error ? `!${r.error}` : (r?.output ?? '');
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  });
  return (
    <div className="table-wrap">
      <table className="runs">
        <thead>
          <tr>
            <th>program</th>
            {inputs.map((inp, i) => (
              <th key={i}>
                <code>{JSON.stringify(inp)}</code>
              </th>
            ))}
            {onReseed && <th />}
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td>
                <details>
                  <summary>{run.id}</summary>
                  <Code code={run.code} maxHeight={260} />
                </details>
              </td>
              {run.results.map((r, i) => {
                const key = r.error ? `!${r.error}` : (r.output ?? '');
                return (
                  <td key={i} className={r.error ? 'cell-err' : key !== majority[i] ? 'cell-diff' : ''} title={`${r.ms.toFixed(1)} ms`}>
                    <code>{r.error ? `⚠ ${r.error}` : r.output}</code>
                  </td>
                );
              })}
              {onReseed && (
                <td>
                  <button onClick={() => onReseed(run)}>Use as seed</button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">Highlighted cells differ from the most common output for that input; red cells threw an error.</p>
    </div>
  );
}
