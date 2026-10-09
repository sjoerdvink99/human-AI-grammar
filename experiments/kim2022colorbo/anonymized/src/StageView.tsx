// Shows the intermediate tool outputs of process 2: r6, r7, r8*/r9*, r10*.
import { useEffect, useRef, useState } from 'react';
import { FEATURE_NAMES } from '../shared/types';
import { drawMask, drawRaster, strokeBoxes } from './canvasUtil';
import type { Run } from './App';

export function StageView({ run }: { run: Run }) {
  const r6 = useRef<HTMLCanvasElement>(null);
  const r7 = useRef<HTMLCanvasElement>(null);
  const r8 = useRef<HTMLCanvasElement>(null);
  const r10 = useRef<HTMLCanvasElement>(null);
  const [showFeatures, setShowFeatures] = useState(false);

  useEffect(() => {
    drawRaster(r6.current!, run.r6);
    drawMask(r7.current!, run.r7);
    drawMask(r8.current!, run.r7, [170, 170, 170]);
    strokeBoxes(r8.current!, run.r8.map((c) => c.box), '#d9480f', run.r8.map((c) => String(c.id)));
    drawMask(r10.current!, run.r7, [170, 170, 170]);
    strokeBoxes(r10.current!, run.r10.map((e) => e.box), '#1c7ed6', run.r10.map((e) => `#${e.id}`));
  }, [run]);

  return (
    <div>
      <div className="stages">
        <figure><canvas ref={r6} /><figcaption>r6 · composite of chosen layers</figcaption></figure>
        <figure><canvas ref={r7} /><figcaption>r7 · binarized ink</figcaption></figure>
        <figure><canvas ref={r8} /><figcaption>r8 · {run.r8.length} connected components</figcaption></figure>
        <figure><canvas ref={r10} /><figcaption>r10 · {run.r10.length} composed elements</figcaption></figure>
      </div>
      <button className="link" onClick={() => setShowFeatures(!showFeatures)}>
        {showFeatures ? 'Hide' : 'Show'} component features (r9)
      </button>
      {showFeatures && (
        <div className="table-wrap short">
          <table>
            <thead>
              <tr><th>component</th><th>box</th>{FEATURE_NAMES.map((f) => <th key={f}>{f}</th>)}</tr>
            </thead>
            <tbody>
              {run.r8.map((c, i) => (
                <tr key={c.id}>
                  <td>{c.id}</td>
                  <td className="muted">{c.box.x},{c.box.y} {c.box.w}×{c.box.h}</td>
                  {run.r9[i].map((v, k) => <td key={k}>{v.toFixed(2)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
