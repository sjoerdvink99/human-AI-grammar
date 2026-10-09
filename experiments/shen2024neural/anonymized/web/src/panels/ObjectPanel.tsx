// Process 4: r1_3 -> [human select] r11 {objectId} -> [tool translate] r12 -> [human specify] r13 -> [model_2 generate]~ r14
// Process 6: r1_3 + r14 -> [human select] r20 -> [tool translate] r1_7
import { useMemo, useState } from 'react';
import type { Rect } from '../../../shared/types';
import { renderObject } from '../../../shared/render';
import { applyTexture } from '../../../shared/scene';
import { api } from '../api';
import { useStudio } from '../store';
import { ImageView, Section, download, useJob } from '../ui';
import { cropSvg } from '../svgdom';

export function ObjectPanel() {
  const s = useStudio();
  const job = useJob();
  const [r11, setR11] = useState<{ objectId: string } | null>(null);
  const [prompt, setPrompt] = useState(''); // r13
  const [r14, setR14] = useState<{ svg: string; objectId: string } | null>(null);
  const [r20, setR20] = useState<Rect | null>(null);
  const obj = s.scene.objects.find((o) => o.id === r11?.objectId) ?? null;
  const r12 = useMemo(() => (obj ? renderObject(obj) : null), [obj]);

  async function generate() {
    if (!obj || !r12) return;
    const svg = await job.run('model_2 generating object appearance…', () =>
      api.guidedGenerate([{ name: `object "${obj.name}"`, description: `isolated flat render of the ${obj.kind} block-out for "${obj.name}"`, svg: r12 }], prompt),
    );
    if (svg) {
      setR14({ svg, objectId: obj.id });
      setR20(null);
    }
  }

  function applyCrop() {
    if (!r14 || !r20) return;
    const target = s.scene.objects.find((o) => o.id === r14.objectId);
    if (!target) return;
    s.commitScene(applyTexture(s.scene, target.id, cropSvg(r14.svg, r20)), 'r1_7', `textured ${target.name} from object image`);
  }

  return (
    <div className="panel">
      <div className="row">
        <Section title="Object" rep="r11">
          <select value={r11?.objectId ?? ''} onChange={(e) => setR11(e.target.value ? { objectId: e.target.value } : null)}>
            <option value="">— choose an object —</option>
            {s.scene.objects.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.kind})
              </option>
            ))}
          </select>
          {r12 && <ImageView svg={r12} className="thumb" />}
          {r12 && <small className="muted">isolated render <code className="rep">r12</code></small>}
        </Section>
        <Section title="Prompt" rep="r13">
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. weathered stone cottage wall with ivy" />
          <button className="primary" disabled={!obj || !prompt.trim() || !!job.busy} onClick={generate}>
            Generate appearance
          </button>
          {job.status}
        </Section>
      </div>
      {r14 && (
        <Section title="Object image" rep="r14" aside={<button className="link" onClick={() => download(r14.svg, 'r14')}>download</button>}>
          <div className="row">
            <ImageView svg={r14.svg} className="medium" region={r20} onRegion={setR20} />
            <div className="col">
              <p className="muted">Drag a crop <code className="rep">r20</code> over the image, then apply it as the texture of “{s.scene.objects.find((o) => o.id === r14.objectId)?.name}”.</p>
              <button className="primary" disabled={!r20} onClick={applyCrop}>
                Apply crop as texture
              </button>
              <button onClick={() => setR20({ x: 0, y: 0, w: 512, h: 512 })}>Select whole image</button>
            </div>
          </div>
        </Section>
      )}
    </div>
  );
}
