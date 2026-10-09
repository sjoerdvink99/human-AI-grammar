// Process 5: r1_3 -> [human generate] r1_4 + r15 -> [tool translate] r16 + r17 -> [human specify] r18 -> [model_2 generate]~ r19
import { useMemo, useState } from 'react';
import { renderScene, renderSketch } from '../../../shared/render';
import { api } from '../api';
import { useStudio } from '../store';
import { ImageView, Section, download, useJob } from '../ui';

export function SketchPanel() {
  const s = useStudio();
  const job = useJob();
  const [prompt, setPrompt] = useState(''); // r18
  const [r19, setR19] = useState<string[]>([]);
  const r16 = useMemo(() => renderScene(s.scene, s.camera, { textures: false, grid: false, idPrefix: 'r16', background: '#ffffff' }), [s.scene, s.camera]);
  const r17 = useMemo(() => renderSketch(s.strokes), [s.strokes]);

  async function generate() {
    const svg = await job.run('model_2 generating from scene + sketch…', () =>
      api.guidedGenerate(
        [
          { name: 'scene view', description: 'flat-shaded render of the 3D block-out; each polygon\'s data-label names its object', svg: r16 },
          { name: 'sketch', description: 'freehand strokes drawn over the same view (same coordinates): add what they depict to the picture', svg: r17 },
        ],
        prompt,
      ),
    );
    if (svg) setR19((xs) => [svg, ...xs]);
  }

  return (
    <div className="panel">
      <p className="muted">Edit the scene and use <b>Sketch</b> mode to draw over the view <code className="rep">r15</code>. Both are rendered and combined into one image.</p>
      <div className="row">
        <Section title="Scene render" rep="r16">
          <ImageView svg={r16} className="thumb" />
        </Section>
        <Section title="Sketch render" rep="r17">
          <ImageView svg={r17} className="thumb" />
          <div className="row small">
            <button onClick={() => s.setMode('sketch')}>Sketch</button>
            <button disabled={!s.strokes.length} onClick={() => s.setStrokes(s.strokes.slice(0, -1))}>Undo stroke</button>
            <button disabled={!s.strokes.length} onClick={() => s.setStrokes([])}>Clear</button>
          </div>
        </Section>
        <Section title="Prompt" rep="r18">
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. add a winding path and a fence along the strokes" />
          <button className="primary" disabled={!prompt.trim() || !!job.busy} onClick={generate}>
            Generate from scene + sketch
          </button>
          {job.status}
        </Section>
      </div>
      <div className="gallery">
        {r19.map((svg, i) => (
          <figure key={i}>
            <ImageView svg={svg} className="medium" />
            <figcaption>
              <code className="rep">r19</code> <button className="link" onClick={() => download(svg, 'r19')}>download</button>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
