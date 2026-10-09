// Process 5 output: r26 (composition, versioned) → [tool_5 translate] r27
import { current, useApp } from '../store';
import { VegaChart, compositionSpec } from '../tools/tool5_render';

export function ComposedView() {
  const { r26_composition, r3_schema } = useApp();
  const cur = current(r26_composition);
  if (!cur || !r3_schema) return null;
  return (
    <section className="panel">
      <h2>
        <span className="step">5</span> Composed view <span className="rid">r26_{cur.version} → r27</span>
      </h2>
      <div className="scroll-x">
        <VegaChart spec={compositionSpec(cur.value)} rows={r3_schema.rows} />
      </div>
      <div className="versions">
        {r26_composition.map((v) => (
          <div key={v.version} className={`version ${v === cur ? 'cur' : ''}`}>
            <span>r26_{v.version}</span>
            <span className="muted tiny">{v.note}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
