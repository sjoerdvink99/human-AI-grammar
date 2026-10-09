// Process 3: (r3 + r1) -> [human generate] -> (+ r5_2 reference) -> [model modify]~ -> (r6_2)* -> [human select] -> (r3_2)
import { useState } from 'react';
import type { Visual } from '../../shared/types.ts';
import { useCollection } from '../api.ts';
import { CandidateGrid, CountPicker } from '../components/CandidateGrid.tsx';
import { ReferenceInput } from '../components/ReferenceInput.tsx';
import { VisualImg } from '../components/VisualImg.tsx';
import { setWorking, useApp } from '../state.tsx';

export function ReferenceEdit() {
  const { state, update } = useApp();
  const [reference, setReference] = useState<Visual | null>(null);
  const [n, setN] = useState(3);
  const gen = useCollection();
  const working = state.working!;

  return (
    <div className="flow">
      <p className="hint">Sketch or upload a reference. The model changes the working image to bring in what the reference shows.</p>
      <div className="row top">
        <div>
          <h4>Working image</h4>
          <VisualImg visual={working} size={320} className="frame" />
        </div>
        <div>
          <h4>Reference</h4>
          <ReferenceInput value={reference} onChange={setReference} />
        </div>
      </div>
      <div className="row">
        <button
          className="primary"
          disabled={!reference || gen.busy}
          onClick={() => gen.run({ op: 'modifyWithReference', working, prompt: state.prompt, reference: reference! }, n)}
        >
          {gen.busy ? 'Modifying…' : 'Modify with reference'}
        </button>
        <CountPicker n={n} setN={setN} />
      </div>
      <CandidateGrid slots={gen.slots} onChoose={(v) => update((s) => setWorking(s, v, 'P3 reference edit'))} chosenId={state.working?.id} />
    </div>
  );
}
