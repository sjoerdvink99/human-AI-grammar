// Process 2: (r4 prompt) -> [human generate] (r5 sketch) -> [model generate]~ -> (r6)* -> [human select] -> (r7 result)
import { useState } from 'react';
import { useCollection, type Slot } from '../api.ts';
import { CandidateGrid, CountPicker } from '../components/CandidateGrid.tsx';
import { ReferenceInput } from '../components/ReferenceInput.tsx';
import { VisualImg, visualSrc } from '../components/VisualImg.tsx';
import { useApp } from '../state.tsx';

export function SketchMode() {
  const { state, update } = useApp();
  const sk = state.sketch;
  const gen = useCollection();
  const [n, setN] = useState(3);
  const set = (patch: Partial<typeof sk>) => update((s) => ({ ...s, sketch: { ...s.sketch, ...patch } }));

  const run = async () => {
    if (!sk.reference) return;
    const r6 = await gen.run({ op: 'generateFromSketch', prompt: sk.prompt.trim(), reference: sk.reference }, n);
    if (r6.length) set({ candidates: r6 });
  };
  const slots: Slot[] = gen.slots.length ? gen.slots : sk.candidates.map((visual) => ({ status: 'done', visual }));

  return (
    <div className="mode">
      <section className="panel">
        <h2>
          <span className="tag">P2</span> Sketch to image
        </h2>
        <label>
          Prompt
          <textarea rows={3} value={sk.prompt} placeholder="What the sketch shows, e.g. “a red kite over green hills”" onChange={(e) => set({ prompt: e.target.value })} />
        </label>
        <ReferenceInput value={sk.reference} onChange={(v) => set({ reference: v })} size={400} />
        <div className="row">
          <button className="primary" disabled={!sk.reference || !sk.prompt.trim() || gen.busy} onClick={run}>
            {gen.busy ? 'Generating…' : 'Generate from sketch'}
          </button>
          <CountPicker n={n} setN={setN} />
        </div>
      </section>
      <section className="panel grow">
        <h2>Candidates</h2>
        {slots.length === 0 && <p className="hint">Draw a sketch and describe it; candidates appear here.</p>}
        <CandidateGrid slots={slots} chosenId={sk.chosen?.id} chooseLabel="Choose" onChoose={(v) => set({ chosen: v })} />
        {sk.chosen && (
          <>
            <h2>Result</h2>
            <VisualImg visual={sk.chosen} size={420} className="frame" />
            <a className="small" download="sketch-result.svg" href={visualSrc(sk.chosen)}>
              Download
            </a>
          </>
        )}
      </section>
    </div>
  );
}
