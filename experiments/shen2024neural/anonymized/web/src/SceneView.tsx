// Main scene view (r1 + r2). Human steps on the spatial medium itself:
//  P1 [human generate] orbit/zoom camera, add/edit objects (with Inspector)
//  P1 [human select]   click objects (r3) and a ground point (r4); [tool translate] "Move here"
//  P3 [human select]   frame mode: drag a square frame (r7)
//  P5 [human generate] sketch mode: draw strokes (r15)
//  P16 [human generate] label mode: drag regions and name them (r34)
import { useMemo, useRef, useState } from 'react';
import type { Point2 } from '../../shared/types';
import { cameraBasis, pickGround, project, renderLabels, renderScene, VIEW } from '../../shared/render';
import { placeObjects, makeObject, newId } from '../../shared/scene';
import { normRect } from '../../shared/svg';
import { useStudio, type SceneMode } from './store';

export function SceneView() {
  const s = useStudio();
  const { scene, camera, mode } = s;
  const host = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ start: Point2; last: Point2; moved: boolean; button: number } | null>(null);
  const [live, setLive] = useState<Point2[] | null>(null); // stroke in progress / rect corners

  const svg = useMemo(() => renderScene(scene, camera, { highlight: s.selectedIds }), [scene, camera, s.selectedIds]);

  const toView = (e: React.PointerEvent | React.WheelEvent): Point2 => {
    const r = host.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * VIEW, y: ((e.clientY - r.top) / r.height) * VIEW };
  };

  function onDown(e: React.PointerEvent) {
    host.current!.setPointerCapture(e.pointerId);
    const p = toView(e);
    setDrag({ start: p, last: p, moved: false, button: e.button });
    if (mode !== 'select') setLive([p]);
  }

  function onMove(e: React.PointerEvent) {
    if (!drag) return;
    const p = toView(e);
    const moved = drag.moved || Math.hypot(p.x - drag.start.x, p.y - drag.start.y) > 4;
    if (mode === 'select' && moved) {
      // orbit
      const dx = p.x - drag.last.x, dy = p.y - drag.last.y;
      s.setCamera({ ...camera, azimuth: camera.azimuth - dx * 0.4, elevation: Math.max(2, Math.min(85, camera.elevation + dy * 0.3)) });
    } else if (mode === 'sketch') {
      setLive((l) => [...(l ?? []), p]);
    } else if (mode === 'frame' || mode === 'label') {
      let b = p;
      if (mode === 'frame') {
        // square frame so the generated 512×512 image maps 1:1 onto it
        const side = Math.max(Math.abs(p.x - drag.start.x), Math.abs(p.y - drag.start.y));
        b = { x: drag.start.x + Math.sign(p.x - drag.start.x || 1) * side, y: drag.start.y + Math.sign(p.y - drag.start.y || 1) * side };
      }
      setLive([drag.start, b]);
    }
    setDrag({ ...drag, last: p, moved });
  }

  function onUp(e: React.PointerEvent) {
    if (!drag) return;
    const p = toView(e);
    if (mode === 'select' && !drag.moved) {
      const target = (e.target as Element).closest?.('[data-object-id]');
      // pointer capture retargets events to the host, so hit-test explicitly
      const hit = target ?? document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-object-id]');
      const id = hit?.getAttribute('data-object-id');
      if (id) {
        s.setSelectedIds(e.shiftKey ? (s.selectedIds.includes(id) ? s.selectedIds.filter((x) => x !== id) : [...s.selectedIds, id]) : [id]);
      } else {
        s.setDropPoint(pickGround(camera, p.x, p.y)); // r4
      }
    } else if (mode === 'sketch' && live && live.length > 1) {
      s.setStrokes([...s.strokes, live]);
    } else if (mode === 'frame' && live?.length === 2) {
      const r = normRect(live[0], live[1]);
      s.setFrame(r.w > 16 ? r : null);
    } else if (mode === 'label' && live?.length === 2) {
      const r = normRect(live[0], live[1]);
      if (r.w > 10 && r.h > 10) {
        const text = s.pendingLabel.trim() || window.prompt('What belongs in this region?')?.trim();
        if (text) s.setLabels([...s.labels, { id: newId('label'), text, rect: r }]);
      }
    }
    setDrag(null);
    setLive(null);
  }

  // projected drop marker
  const marker = s.dropPoint ? project(cameraBasis(camera), s.dropPoint) : null;
  const liveRect = live && live.length === 2 && (mode === 'frame' || mode === 'label') ? normRect(live[0], live[1]) : null;

  function moveHere() {
    if (!s.dropPoint) return;
    const r = placeObjects(scene, camera, s.selectedIds, s.dropPoint); // P1 [tool translate] -> r1_3 + r2_2
    s.commitScene(r.scene, 'r1_3', `moved ${s.selectedIds.length} object(s)`);
    s.setCamera(r.camera);
    s.setDropPoint(null);
  }

  function addObj(kind: 'box' | 'sphere' | 'cylinder') {
    const at = s.dropPoint ?? [camera.target[0], 0, camera.target[2]];
    const o = makeObject(kind, [Math.round(at[0] * 4) / 4, 0, Math.round(at[2] * 4) / 4]);
    s.commitScene({ objects: [...scene.objects, o] }, 'r1_2', `added ${kind}`);
    s.setSelectedIds([o.id]);
  }

  const modes: [SceneMode, string, string][] = [
    ['select', 'Select / orbit', 'Click objects (shift = multi), click ground to pick a point, drag to orbit, wheel to zoom'],
    ['frame', 'Frame', 'Drag a square frame for view-to-image generation (r7)'],
    ['sketch', 'Sketch', 'Draw strokes over the view (r15)'],
    ['label', 'Label', 'Drag a region and name it (r34)'],
  ];

  return (
    <div className="sceneview">
      <div className="toolbar">
        <div className="seg">
          {modes.map(([m, label, tip]) => (
            <button key={m} className={mode === m ? 'on' : ''} title={tip} onClick={() => s.setMode(m)}>
              {label}
            </button>
          ))}
        </div>
        <div className="seg">
          <button onClick={() => addObj('box')}>+ Box</button>
          <button onClick={() => addObj('sphere')}>+ Sphere</button>
          <button onClick={() => addObj('cylinder')}>+ Cylinder</button>
        </div>
        <div className="seg">
          <button disabled={!s.selectedIds.length || !s.dropPoint} onClick={moveHere} title="P1 tool translate: move selection to the picked ground point">
            Move here
          </button>
          <button disabled={!s.selectedIds.length} onClick={() => { s.commitScene({ objects: scene.objects.filter((o) => !s.selectedIds.includes(o.id)) }, 'r1_2', 'deleted'); s.setSelectedIds([]); }}>
            Delete
          </button>
        </div>
      </div>
      <div
        ref={host}
        className={`scenecanvas mode-${mode}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onWheel={(e) => s.setCamera({ ...camera, distance: Math.max(2, Math.min(40, camera.distance * (e.deltaY > 0 ? 1.08 : 0.93))) })}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="scenesvg" dangerouslySetInnerHTML={{ __html: svg }} />
        <svg className="sceneoverlay" viewBox={`0 0 ${VIEW} ${VIEW}`} preserveAspectRatio="none">
          {s.frame && <rect x={s.frame.x} y={s.frame.y} width={s.frame.w} height={s.frame.h} fill="none" stroke="#7048e8" strokeWidth={2} strokeDasharray="8 4" />}
          {s.strokes.map((st, i) => (
            <polyline key={i} points={st.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#111" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {mode === 'sketch' && live && <polyline points={live.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#111" strokeWidth={3} />}
          <g dangerouslySetInnerHTML={{ __html: renderLabels(s.labels) }} />
          {liveRect && <rect x={liveRect.x} y={liveRect.y} width={liveRect.w} height={liveRect.h} fill="rgba(112,72,232,0.08)" stroke="#7048e8" strokeDasharray="6 3" />}
          {marker && marker[2] > 0 && (
            <g>
              <circle cx={marker[0]} cy={marker[1]} r={7} fill="none" stroke="#ff7a00" strokeWidth={2.5} />
              <circle cx={marker[0]} cy={marker[1]} r={2} fill="#ff7a00" />
            </g>
          )}
        </svg>
      </div>
      <div className="hint">
        {modes.find((m) => m[0] === mode)![2]}
        {mode === 'select' && s.selectedIds.length > 0 && !s.dropPoint && ' — now click the ground to choose where to move the selection.'}
      </div>
    </div>
  );
}
