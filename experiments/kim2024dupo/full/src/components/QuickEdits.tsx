// Process 7: quick_edit_rules shown after a manual edit; preview, accept (active / all unlocked), or dismiss.
import { useState } from 'react';
import { useStore } from '../state/store';
import { applyRule } from '../grammar/compile';
import { ChartView } from '../render/ChartView';
import { FormalRule } from './FormalRule';

export function QuickEdits() {
  const qe = useStore((s) => s.quickEdits);
  const ab = useStore((s) => s.artboards.find((a) => a.id === s.quickEdits?.artboardId));
  const data = useStore((s) => s.dataset);
  const accept = useStore((s) => s.acceptQuickEdit);
  const dismiss = useStore((s) => s.dismissQuickEdit);
  const [preview, setPreview] = useState<string | null>(null);
  if (!qe || !ab || !data) return null;
  const previewItem = qe.items.find((i) => i.id === preview);

  return (
    <section className="panel quick-edits">
      <h3>
        Quick edits <span className="muted">· after</span> <FormalRule rule={qe.editRule} />
      </h3>
      {qe.items.map((q) => (
        <div key={q.id} className="quick-edit">
          <div>{q.label}</div>
          <FormalRule rule={q.rule} />
          <div className="actions">
            <button className="btn small" onClick={() => setPreview(preview === q.id ? null : q.id)}>
              {preview === q.id ? 'Hide preview' : 'Preview'}
            </button>
            <button className="btn small primary" onClick={() => accept(q, 'active')}>
              Apply here
            </button>
            <button className="btn small" onClick={() => accept(q, 'unlocked')}>
              Apply to unlocked
            </button>
            <button className="btn small ghost" onClick={() => dismiss(q.id)}>
              Dismiss
            </button>
          </div>
        </div>
      ))}
      {previewItem && (
        <div className="qe-preview">
          <ChartView design={applyRule(ab.design, previewItem.rule)} data={data} scale={Math.min(1, 260 / ab.design.width, 220 / ab.design.height)} />
        </div>
      )}
    </section>
  );
}
