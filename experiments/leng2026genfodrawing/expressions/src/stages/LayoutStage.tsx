// P1: [model_2 generate]~ layout_1 → [human modify] layout_2 → [human generate] sketch_1
import { Status, useBusy } from '../components/common';
import { LayoutSketchEditor } from '../components/LayoutSketchEditor';
import { generateLayout } from '../flow';
import { useStore } from '../store';

export function LayoutStage() {
  const { description, chosenElements, layout, set } = useStore();
  const busy = useBusy('layout');
  if (!description) return null;
  return (
    <section className="stage">
      <header>
        <h2>Lay out and sketch</h2>
        <p className="hint">{description}</p>
      </header>
      <div className="row top">
        {layout ? <LayoutSketchEditor /> : <div className="placeholder">{busy ? '' : 'No layout yet.'}</div>}
        <aside className="panel side">
          <h3>Elements</h3>
          <div className="chips">{chosenElements.map((e) => <span key={e.text} className="chip on">{e.text}</span>)}</div>
          <button onClick={() => generateLayout()} disabled={busy}>{layout ? 'Regenerate layout' : 'Generate layout'}</button>
          <Status k="layout" />
          {layout && <button className="primary" onClick={() => set({ stage: 4 })}>Choose a style →</button>}
        </aside>
      </div>
    </section>
  );
}
