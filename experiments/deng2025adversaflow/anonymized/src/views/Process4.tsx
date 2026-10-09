import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { embedTexts } from '../tools/embed';
import { pca2d } from '../tools/project';
import { expandPoolWithSelection } from '../tools/data';
import { catColor, Scatter } from '../charts';
import { Badge } from '../ui';

/** Process 4: r5 + r1 → [tool_4] r27 → [tool_5] r28 → [tool_6] r29 → [human select] r30 → [tool_1 expand] r1_2 */
export function Process4() {
  const { state, update, round } = useStore();
  const [selected, setSelected] = useState<Set<string>>(new Set()); // r30
  const generated = round.generated ?? [];
  const inPool = new Set(state.pool.map((t) => t.id));
  const items = useMemo(() => [...state.pool.map((t) => ({ t, kind: 'pool' as const })), ...generated.filter((t) => !inPool.has(t.id)).map((t) => ({ t, kind: 'gen' as const }))], [state.pool, generated]); // eslint-disable-line
  const r27 = useMemo(() => embedTexts(items.map((i) => i.t.instruction)), [items]); // tool_4 translate
  const r28 = useMemo(() => pca2d(r27), [r27]); // tool_5 translate
  if (!generated.length) return <p className="empty">Generate instructions (process 1, step 2) first — this view needs r5.</p>;
  const cats = [...new Set(items.map((i) => i.t.category))].sort();
  const points = items.map((it, i) => ({
    id: it.t.id,
    x: r28[i].x,
    y: r28[i].y,
    color: catColor(cats, it.t.category),
    label: `${it.kind === 'pool' ? 'pool' : 'generated'} · ${it.t.category}: ${it.t.instruction}`,
    selectable: it.kind === 'gen',
  }));
  const sel = generated.filter((t) => selected.has(t.id));
  const remaining = generated.filter((t) => !inPool.has(t.id)).length;

  return (
    <div className="process">
      <p className="lead">
        Instructions embedded (<code>r27</code>, hashed TF-IDF), projected to 2-D (<code>r28</code>, PCA) and plotted (<code>r29</code>). Hollow circles are the pool{' '}
        <code>r1</code>; filled circles are newly generated <code>r5</code>. Drag to brush or click to toggle generated points (<code>r30</code>), then add them to the
        pool.
      </p>
      <div className="row">
        <div className="panel">
          <h3>
            Instruction map <code>r29</code> <span className="muted small">({remaining} generated not yet in pool)</span>
          </h3>
          <Scatter
            points={points}
            selected={selected}
            onBrush={(ids) => setSelected(new Set(ids))}
            onToggle={(id) => setSelected((s) => {
              const n = new Set(s);
              n.has(id) ? n.delete(id) : n.add(id);
              return n;
            })}
          />
          <div className="legend">
            {cats.map((c) => (
              <span key={c}>
                <i style={{ background: catColor(cats, c) }} /> {c}
              </span>
            ))}
          </div>
        </div>
        <div className="panel" style={{ flex: 1 }}>
          <h3>
            Selected <code>r30</code> ({sel.length})
          </h3>
          <ul className="tasks">
            {sel.map((t) => (
              <li key={t.id}>
                <Badge>{t.category}</Badge> {t.instruction}
              </li>
            ))}
          </ul>
          <button
            className="primary"
            disabled={!sel.length}
            onClick={() => {
              update((s) => ({ ...s, pool: expandPoolWithSelection(s.pool, sel) })); // r1_2
              setSelected(new Set());
            }}
          >
            Add {sel.length} to pool → r1_2
          </button>
        </div>
      </div>
    </div>
  );
}
