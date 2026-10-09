// Process 1 steps 14–16: [model_2 generate]~ layout_1 → [human modify] layout_2 → [human generate] sketch_1.
// Process 5 lives in the ConditionsEditor ("Object outline").
import { useEffect } from 'react';
import { useStore } from '../state.ts';
import { post } from '../api.ts';
import type { Layout } from '../types.ts';
import { ConditionsEditor } from '../components/ConditionsEditor.tsx';
import { Busy, ErrorBox, Section, useTask } from '../components/ui.tsx';

export function SketchStep({ next }: { next: () => void }) {
  const { s, patch } = useStore();
  const t = useTask();

  const suggest = () =>
    t.run('Planning the layout…', async () => {
      const r = await post<{ layout: Layout }>('/api/layout', {
        found_object: s.found_object,
        object_box: s.object_box,
        description: s.description,
        chosen_elements: s.chosen_elements,
      });
      patch({ layout_suggested: r.layout, layout: r.layout.map((b) => ({ ...b })) });
    });

  useEffect(() => {
    if (!s.layout && !t.busy) suggest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="step">
      <Section
        title="Arrange the elements and sketch"
        aside={
          <button onClick={suggest} disabled={!!t.busy}>
            Suggest a new layout
          </button>
        }
      >
        <p className="muted small">
          Drag the boxes to place each element, then switch to the pen to rough in shapes. Use <em>Object outline</em> to trace all or
          part of the object as a guide line.
        </p>
        <Busy label={t.busy} />
        <ErrorBox error={t.error} onRetry={suggest} />
        <ConditionsEditor />
      </Section>
      <div className="row end">
        <button className="primary" disabled={!s.layout} onClick={next}>
          Generate references →
        </button>
      </div>
    </div>
  );
}
