/** P5: r23 shown as a heat-map matrix; clicking cells builds the selection r24. */
import { Graph } from '../lib/graph';

interface Props {
  freq: number[][];
  graph: Graph;
  selected: [number, number][];
  onToggle: (cell: [number, number]) => void;
}

export function EdgeFrequencyMatrix({ freq, graph, selected, onToggle }: Props) {
  const isSel = (i: number, j: number) => selected.some(([a, b]) => a === i && b === j);
  return (
    <table className="freq-matrix">
      <thead>
        <tr>
          <th className="corner">from ↓ / to →</th>
          {graph.nodes.map((n) => (
            <th key={n} className="col-head"><span>{n}</span></th>
          ))}
        </tr>
      </thead>
      <tbody>
        {graph.nodes.map((src, i) => (
          <tr key={src}>
            <th>{src}</th>
            {graph.nodes.map((dst, j) => {
              if (i === j) return <td key={dst} className="diag" />;
              const f = freq[i][j];
              const inUser = graph.adj[i][j] === 1;
              const disagree = (f >= 0.5) !== inUser;
              return (
                <td
                  key={dst}
                  className={`cell ${isSel(i, j) ? 'sel' : ''} ${inUser ? 'in-user' : ''} ${disagree ? 'disagree' : ''}`}
                  style={{ background: `rgba(31, 78, 121, ${f})`, color: f > 0.55 ? '#fff' : '#222' }}
                  onClick={() => onToggle([i, j])}
                  title={`${src} → ${dst}: in ${(f * 100).toFixed(0)}% of population graphs${inUser ? '; in your graph' : ''}`}
                >
                  {(f * 100).toFixed(0)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
