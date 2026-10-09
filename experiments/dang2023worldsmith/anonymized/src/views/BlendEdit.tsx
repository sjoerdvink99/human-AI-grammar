// Process 8: (r3 + r18) -> [human compose] -> (r19 composite) -> [human select] (r20 region)
//   -> [human specify] (r21 instruction) -> [model modify]~ -> (r22)* -> [human select] -> (r3_4)
import { useState } from 'react';
import type { Rect, Visual } from '../../shared/types.ts';
import { useCollection } from '../api.ts';
import { BoxCanvas, PALETTE } from '../components/BoxCanvas.tsx';
import { CandidateGrid, CountPicker } from '../components/CandidateGrid.tsx';
import { setWorking, useApp } from '../state.tsx';
import { composeOverlay } from '../tools/overlay.ts';
import { normalizeRect, translateRegions } from '../tools/regions.ts';

export function BlendEdit() {
  const { state, update } = useApp();
  const working = state.working!;
  const source = state.blendSource; // r18
  const [placement, setPlacement] = useState<Rect>({ x: 176, y: 176, w: 160, h: 160 });
  const [composite, setComposite] = useState<Visual | null>(null); // r19
  const [region, setRegion] = useState<Rect | null>(null); // r20
  const [instruction, setInstruction] = useState(''); // r21
  const [n, setN] = useState(3);
  const gen = useCollection();

  if (!source) {
    return (
      <p className="hint big">
        Pick an image to blend in: in the exploration graph, use <b>⧉ blend</b> on an image node (for example one generated with <b>Branch</b>).
      </p>
    );
  }

  if (!composite) {
    return (
      <div className="flow">
        <p className="hint">Step 1 — place the image: drag to move, drag the corner to resize. Then fix the composite.</p>
        <div className="row top">
          <BoxCanvas
            background={working}
            size={400}
            allowDraw={false}
            activeId="paste"
            items={[{ id: 'paste', box: placement, color: PALETTE[1], image: source }]}
            onChange={(_id, b) => setPlacement(b)}
          />
          <div className="instructions">
            <button
              className="primary"
              onClick={() => {
                setComposite(composeOverlay(working, source, normalizeRect(placement)));
                setRegion(normalizeRect({ x: placement.x - 16, y: placement.y - 16, w: placement.w + 32, h: placement.h + 32 }));
              }}
            >
              Fix composite →
            </button>
            <button onClick={() => update((s) => ({ ...s, blendSource: null }))}>Choose another image</button>
          </div>
        </div>
      </div>
    );
  }

  const spec = region ? translateRegions([instruction || 'blend the pasted image naturally into the scene'], [region])[0] : undefined;

  return (
    <div className="flow">
      <p className="hint">Step 2 — drag the region the model should rework (pre-filled around the pasted image) and say what to do there.</p>
      <div className="row top">
        <BoxCanvas
          background={composite}
          size={400}
          activeId="region"
          items={[{ id: 'region', box: region, color: PALETTE[0], label: 'region' }]}
          onChange={(_id, b) => setRegion(b)}
        />
        <div className="instructions">
          <textarea rows={3} value={instruction} placeholder="e.g. make the cat sit naturally on the bench, match the lighting" onChange={(e) => setInstruction(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={!spec || gen.busy} onClick={() => gen.run({ op: 'blendRegion', composite, region: spec! }, n)}>
              {gen.busy ? 'Blending…' : 'Blend'}
            </button>
            <CountPicker n={n} setN={setN} />
          </div>
          <button onClick={() => { setComposite(null); gen.clear(); }}>← Re-place image</button>
        </div>
      </div>
      <CandidateGrid
        slots={gen.slots}
        chosenId={state.working?.id}
        onChoose={(v) => {
          update((s) => setWorking(s, v, 'P8 blend'));
          setComposite(null);
          gen.clear();
        }}
      />
    </div>
  );
}
