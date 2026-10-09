// Process 16: r1_3 -> [human generate] r34 (labels on the view) -> [model_6 generate]~ r35
import { useState } from 'react';
import { renderScene } from '../../../shared/render';
import { api } from '../api';
import { useStudio } from '../store';
import { ImageView, Section, download, useJob } from '../ui';

export function LabelPanel() {
  const s = useStudio();
  const job = useJob();
  const [r35, setR35] = useState<string[]>([]);

  async function generate() {
    const layout = renderScene(s.scene, s.camera, { textures: false, grid: false, idPrefix: 'lay', background: '#ffffff' });
    const svg = await job.run('model_6 generating from labelled layout…', () => api.layoutToImage(layout, s.labels));
    if (svg) setR35((xs) => [svg, ...xs]);
  }

  return (
    <div className="panel">
      <p className="muted">Use <b>Label</b> mode and drag regions on the scene view; each region gets the text below <code className="rep">r34</code>.</p>
      <div className="row">
        <Section title="Labels" rep="r34">
          <input value={s.pendingLabel} onChange={(e) => s.setPendingLabel(e.target.value)} placeholder="text for the next region, e.g. 'a red dragon'" />
          <button onClick={() => s.setMode('label')}>Draw labelled region</button>
          <ul className="labels">
            {s.labels.map((l) => (
              <li key={l.id}>
                <input value={l.text} onChange={(e) => s.setLabels(s.labels.map((x) => (x.id === l.id ? { ...x, text: e.target.value } : x)))} />
                <button className="link" onClick={() => s.setLabels(s.labels.filter((x) => x.id !== l.id))}>remove</button>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Generate" rep="r35">
          <button className="primary" disabled={!s.labels.length || !!job.busy} onClick={generate}>
            Generate from labelled layout
          </button>
          {job.status}
        </Section>
      </div>
      <div className="gallery">
        {r35.map((svg, i) => (
          <figure key={i}>
            <ImageView svg={svg} className="medium" />
            <figcaption>
              <code className="rep">r35</code> <button className="link" onClick={() => download(svg, 'r35')}>download</button>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
