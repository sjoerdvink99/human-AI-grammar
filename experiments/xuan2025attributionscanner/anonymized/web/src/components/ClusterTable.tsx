// r15 cluster table (from r11), sorted by error rate. [human select]: click a row.
import type { Annotation, Run } from '../api';
import { pct } from '../api';

export function ClusterTable({ run, selected, onSelect, annotations }: { run: Run; selected: number | null; onSelect: (c: number) => void; annotations: Annotation[] }) {
  const rows = [...run.overview.clusterStats].sort((a, b) => b.errorRate - a.errorRate || b.n - a.n);
  return (
    <table className="clusters">
      <thead>
        <tr>
          <th>Cluster</th>
          <th>n</th>
          <th>Accuracy</th>
          <th>Mean conf.</th>
          <th>True classes</th>
          <th>Top concepts</th>
          <th>Annotation</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => {
          const ann = annotations.filter((a) => a.cluster === s.cluster);
          return (
            <tr key={s.cluster} className={selected === s.cluster ? 'sel' : ''} onClick={() => onSelect(s.cluster)}>
              <td>C{s.cluster}</td>
              <td>{s.n}</td>
              <td>
                <div className="bar"><i style={{ width: pct(s.accuracy), background: s.errorRate > 0.3 ? '#b91c1c' : '#475569' }} /></div>
                {pct(s.accuracy)}
              </td>
              <td>{pct(s.meanConfidence)}</td>
              <td>{Object.entries(s.classMix).map(([k, v]) => `${k} ${v}`).join(', ')}</td>
              <td>{s.topConcepts.map((c) => c.concept).join(', ')}</td>
              <td>{ann.map((a) => <span key={a.id} className={`chip v-${a.verdict}`}>{a.name}</span>)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
