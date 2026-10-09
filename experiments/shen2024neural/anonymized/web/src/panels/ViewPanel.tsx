// Process 3: r1_3 + r2_2 -> [human select] r7 -> [tool translate] r8 -> [human specify] r9 -> [model_2 generate]~ r10
// Process 7: r1_3 + r2_2 + r10 -> [tool decompose] r21* -> [tool translate] r22* -> [model_3 extract] r23*
//            -> [tool match] r24* -> [tool translate] r1_5
import { useMemo, useState } from 'react';
import type { Camera, ImageDoc, ProjectedObject, Rect, Segment, SegmentMatch } from '../../../shared/types';
import { renderScene } from '../../../shared/render';
import { decomposeScene, matchSegments, projectFootprints } from '../../../shared/project';
import { applyTexture, newId } from '../../../shared/scene';
import { api } from '../api';
import { useStudio } from '../store';
import { ImageView, Section, download, useJob } from '../ui';
import { subsetSvg } from '../svgdom';

interface ViewResult {
  image: ImageDoc; // r10
  camera: Camera; // r2_2 at generation time
  frame: Rect | undefined; // r7
  projection?: { objects: ProjectedObject[]; segments: Segment[]; matches: SegmentMatch[] };
}

export function ViewPanel() {
  const s = useStudio();
  const job = useJob();
  const [prompt, setPrompt] = useState(''); // r9
  const [results, setResults] = useState<ViewResult[]>([]);
  const frame = s.frame ?? undefined;
  // r8: deterministic flat render of the framed view (no textures, so it is a clean structural guide)
  const r8 = useMemo(() => renderScene(s.scene, s.camera, { frame, textures: false, grid: false, idPrefix: 'r8', background: '#ffffff' }), [s.scene, s.camera, frame]);

  async function generate() {
    const camera = s.camera;
    const svg = await job.run('model_2 generating from view…', () =>
      api.guidedGenerate([{ name: 'scene view', description: 'flat-shaded render of the 3D block-out from the chosen camera and frame; each polygon\'s data-label names the object it belongs to', svg: r8 }], prompt),
    );
    if (svg) setResults((rs) => [{ image: { id: newId('r10'), rep: 'r10_1', svg, note: prompt, createdAt: Date.now() }, camera, frame }, ...rs]);
  }

  async function projectOntoScene(res: ViewResult) {
    await job.run('Projecting onto scene: segmenting image (model_3)…', async () => {
      const r21 = decomposeScene(s.scene); // [tool decompose]
      const r22 = projectFootprints(r21, res.camera, res.frame); // [tool translate]
      const r23 = await api.segment(res.image.svg); // [model_3 extract]
      const r24 = matchSegments(r22, r23); // [tool match]
      // [tool translate] r24* -> r1_5: each matched object gets the image of its segment as texture
      const textures = r24.map((m) => {
        const crop = m.segment.bbox.w > 2 && m.segment.bbox.h > 2 ? m.segment.bbox : r22.find((o) => o.objectId === m.objectId)!.bbox;
        return [m.objectId, subsetSvg(res.image.svg, m.segment.elementIds, crop)] as const;
      });
      setResults((rs) => rs.map((r) => (r === res ? { ...r, projection: { objects: r22, segments: r23, matches: r24 } } : r)));
      if (r24.length) s.commitScene((cur) => textures.reduce((sc, [id, tex]) => applyTexture(sc, id, tex), cur), 'r1_5', `projected view image onto ${r24.length} object(s)`);
      else throw new Error('No segment matched any scene object; try a frame that shows the objects larger.');
    });
  }

  const names = Object.fromEntries(s.scene.objects.map((o) => [o.id, o.name]));

  return (
    <div className="panel">
      <p className="muted">
        Choose a viewpoint and use <b>Frame</b> mode to drag a square frame <code className="rep">r7</code> (optional). The framed view is rendered <code className="rep">r8</code> and used as the guide for generation.
      </p>
      <div className="row">
        <Section title="Guide render" rep="r8">
          <ImageView svg={r8} className="thumb" />
          <div className="row small">
            <button onClick={() => s.setMode('frame')}>Draw frame</button>
            {s.frame && <button onClick={() => s.setFrame(null)}>Clear frame</button>}
          </div>
        </Section>
        <Section title="Prompt" rep="r9">
          <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. a cosy cottage at dusk, watercolour" rows={4} />
          <button className="primary" disabled={!prompt.trim() || !!job.busy} onClick={generate}>
            Generate from view
          </button>
          {job.status}
        </Section>
      </div>
      {results.map((res) => (
        <Section key={res.image.id} title="Generated view" rep="r10" aside={<button className="link" onClick={() => download(res.image.svg, 'r10')}>download</button>}>
          <div className="row">
            <ImageView
              svg={res.image.svg}
              className="medium"
              overlays={
                res.projection
                  ? [
                      ...res.projection.objects.map((o) => ({ rect: o.bbox, color: '#ff7a00', label: o.name })),
                      ...res.projection.segments.map((g) => ({ rect: g.bbox, color: '#1c7ed6', label: g.label, dashed: true })),
                    ]
                  : []
              }
            />
            <div className="col">
              <p className="muted">“{res.image.note}”</p>
              <button disabled={!!job.busy} onClick={() => projectOntoScene(res)} title="Process 7">
                Project onto scene
              </button>
              {res.projection && (
                <div className="matches">
                  <b>Matches</b> <code className="rep">r24</code>
                  <ul>
                    {res.projection.matches.map((m) => (
                      <li key={m.objectId}>
                        {names[m.objectId] ?? m.objectId} ← {m.segment.label} <small>({m.score.toFixed(2)})</small>
                      </li>
                    ))}
                  </ul>
                  <small className="muted">orange: projected objects r22 · blue: segments r23</small>
                </div>
              )}
              <button className="link" onClick={() => setResults((rs) => rs.filter((r) => r !== res))}>discard</button>
            </div>
          </div>
        </Section>
      ))}
    </div>
  );
}
