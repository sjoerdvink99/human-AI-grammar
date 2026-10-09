// Process 6: aspect (r25) → embeddings (r26) → 2D projection (r27) → select an image (r28).
import { useState } from 'react';
import type { ImageSource, SpacePoint } from '../../../shared/types';
import { ASPECTS } from '../../../shared/types';
import { post } from '../api';
import { useStore } from '../store';

const OPTIONS = ['overall', ...ASPECTS] as const;

export function SpaceView() {
  const { ws, run, busy, setTab, select } = useStore();
  const [aspect, setAspect] = useState<(typeof OPTIONS)[number]>('overall');
  const [points, setPoints] = useState<SpacePoint[] | null>(null);
  const [shownAspect, setShownAspect] = useState('');
  const [picked, setPicked] = useState<SpacePoint | null>(null);
  if (!ws) return null;

  // r12 (retrieved library images on the map) + r19 (all generated images)
  const images: { image: string; source: ImageSource }[] = [];
  const seen = new Set<string>();
  for (const n of ws.mindMap.nodes) if (n.kind === 'image' && n.source === 'library' && n.image && !seen.has(n.image)) (seen.add(n.image), images.push({ image: n.image, source: 'library' }));
  for (const r of ws.rounds) for (const u of r.images) if (!seen.has(u)) (seen.add(u), images.push({ image: u, source: 'generated' }));

  const compute = async () => {
    const r = await run('model_6 translate → tool_3 translate', `Embedding ${images.length} images by ${aspect}…`, () => post<{ points: SpacePoint[] }>('/api/p6/space', { aspect, images }));
    if (r) (setPoints(r.points), setShownAspect(aspect), setPicked(null));
  };

  const W = 760;
  const H = 520;
  const pad = 50;
  const mapNode = picked && ws.mindMap.nodes.find((n) => n.image === picked.image);
  const round = picked && ws.rounds.find((r) => r.images.includes(picked.image));

  return (
    <div className="space">
      <div className="panel">
        <h2>Image space</h2>
        <p className="muted">Arrange retrieved references (r12) and generated images (r19) by similarity along one aspect.</p>
        <div className="row seg">
          {OPTIONS.map((o) => <button key={o} className={o === aspect ? 'on' : ''} onClick={() => setAspect(o)}>{o}</button>)}
          <span className="spacer" />
          <button className="primary" disabled={!!busy || images.length < 2} onClick={compute}>Map {images.length} images</button>
        </div>
        {images.length < 2 && <p className="muted">Retrieve reference images or generate images first.</p>}
        {points && (
          <div className="space-body">
            <svg width={W} height={H} className="scatter">
              <rect x={0} y={0} width={W} height={H} fill="#fbfbfd" stroke="#ddd" />
              <text x={10} y={H - 8} className="axis">similarity by {shownAspect} (PCA of model_6 embeddings)</text>
              {points.map((p) => {
                const x = pad + p.x * (W - 2 * pad);
                const y = pad + p.y * (H - 2 * pad);
                const on = picked?.image === p.image;
                return (
                  <g key={p.image} transform={`translate(${x - 28},${y - 37})`} onClick={() => setPicked(p)} style={{ cursor: 'pointer' }}>
                    <rect width={56} height={74} rx={3} fill="white" stroke={on ? '#e65100' : p.source === 'generated' ? '#7c4dff' : '#90a4ae'} strokeWidth={on ? 4 : 2} />
                    <image href={p.image} x={2} y={2} width={52} height={70} preserveAspectRatio="xMidYMid slice" />
                  </g>
                );
              })}
            </svg>
            <div className="space-side">
              <p className="small"><span className="dot lib" /> library reference &nbsp; <span className="dot gen" /> generated</p>
              {picked ? (
                <>
                  <img className="preview" src={picked.image} alt="selected" />
                  <p className="small">{picked.source === 'generated' ? `Generated — “${round?.prompt ?? ''}”` : mapNode?.text}</p>
                  {mapNode && <button onClick={() => { select([mapNode.id]); setTab('map'); }}>Show on mind map</button>}
                  {round && <button onClick={() => { useStore.getState().setAttribution({ roundId: round.id, image: picked.image }); setTab('map'); }}>Inspect</button>}
                </>
              ) : (
                <p className="muted small">Click an image to select it.</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
