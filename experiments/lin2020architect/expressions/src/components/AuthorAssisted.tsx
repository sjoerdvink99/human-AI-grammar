// Process 1 — assisted authoring.
// camera_feed + virtual_scene + proxy_library -> [tool_1 extract] planes* -> [model_1 assign] object_class
// -> [tool_2 match] proxy_recommendations* -> [human_1 select] selected_proxy -> [human_1 specify] placement
// -> [tool_3 modify] virtual_scene (loop: next plane)
import { useEffect, useMemo, useState } from 'react';
import type { ObjectClass, Plane } from '../../shared/types.ts';
import type { AppState } from '../state.ts';
import { assignObjectClass } from '../api.ts';
import { outlinePlane } from '../tools/frame.ts';
import { matchProxies } from '../tools/match.ts';
import { SceneView, type SpriteSpec } from './SceneView.tsx';
import { PlacementControls, ProxyCard, SceneToolbar, usePlacementEditor, usePlanes } from './placement.tsx';

type Assign = { status: 'loading' } | { status: 'error'; error: string } | { status: 'done'; objectClass: ObjectClass; confidence: number; reason: string };

export function AuthorAssisted({ app }: { app: AppState }) {
  const feed = app.cameraFeed;
  const { planes, busy } = usePlanes(feed); // tool_1 extract
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [assignments, setAssignments] = useState<Record<string, Assign>>({}); // object_class per plane, cached per frame
  const [selectedProxyId, setSelectedProxyId] = useState<string | null>(null); // selected_proxy_1

  useEffect(() => {
    setSkipped(new Set());
    setAssignments({});
    setSelectedProxyId(null);
  }, [feed]);

  // The loop visits planes largest-first, skipping ones that already carry a proxy or were skipped.
  const furnished = useMemo(() => new Set(app.virtualScene.placements.map((p) => p.planeId)), [app.virtualScene]);
  const queue = planes.filter((p) => !furnished.has(p.id) && !skipped.has(p.id));
  const focus: Plane | null = queue[0] ?? null;

  // model_1 assign: classify the focus plane
  const runAssign = async (plane: Plane) => {
    if (!feed) return;
    setAssignments((a) => ({ ...a, [plane.id]: { status: 'loading' } }));
    try {
      const outlined = await outlinePlane(feed.dataUrl, plane);
      const r = await assignObjectClass(outlined, plane);
      setAssignments((a) => ({ ...a, [plane.id]: { status: 'done', ...r } }));
    } catch (e) {
      setAssignments((a) => ({ ...a, [plane.id]: { status: 'error', error: (e as Error).message } }));
    }
  };
  useEffect(() => {
    if (focus && !assignments[focus.id]) void runAssign(focus);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.id, feed]);

  const assign = focus ? assignments[focus.id] : undefined;
  const objectClass = assign?.status === 'done' ? assign.objectClass : null;

  // tool_2 match
  const recommendations = useMemo(
    () => (objectClass && focus ? matchProxies(objectClass, app.proxyLibrary, focus) : []),
    [objectClass, focus, app.proxyLibrary],
  );

  const editor = usePlacementEditor(planes, focus);
  const selectedAsset = app.proxyLibrary.find((a) => a.id === selectedProxyId) ?? null;

  useEffect(() => {
    editor.cancel();
    setSelectedProxyId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.id]);

  if (!feed) return <p className="muted">Choose a camera feed first.</p>;

  const sprites: SpriteSpec[] = app.virtualScene.placements.flatMap((p) => {
    const asset = app.allAssets.find((a) => a.id === p.assetId);
    return asset ? [{ key: p.uid, asset, x: p.x, y: p.y, scale: p.scale, rotation: p.rotation }] : [];
  });
  if (editor.placement && selectedAsset)
    sprites.push({ key: 'ghost', asset: selectedAsset, ...editor.placement, opacity: 0.75, className: 'ghost' });

  return (
    <div className="mode-layout">
      <div className="stage">
        <SceneView
          frame={feed.dataUrl} width={feed.width} height={feed.height}
          planes={planes} highlightPlaneId={focus?.id} dimPlanes sprites={sprites}
          cursor={editor.placement ? (editor.dragging ? 'grabbing' : 'grab') : 'default'}
          {...editor.handlers}
        />
        <SceneToolbar count={app.virtualScene.placements.length} onUndo={app.undoScene} canUndo={app.canUndo} onClear={app.clearScene} />
        <p className="muted small">
          {busy ? 'Extracting planes…' : `${planes.length} planes extracted · ${queue.length} left to furnish`}
        </p>
      </div>
      <aside className="side">
        <section className="panel">
          <h3>1 · Surface</h3>
          {!focus ? (
            <div>
              <p>Every extracted plane has been furnished or skipped.</p>
              <button onClick={() => setSkipped(new Set())} disabled={!skipped.size}>Revisit skipped planes</button>
            </div>
          ) : (
            <>
              <p>
                Focus: <b style={{ color: '#ff00ff' }}>{focus.id.replace('plane_', 'P')}</b> · {focus.orientation} ·{' '}
                {(focus.area * 100).toFixed(1)}% of frame <span className="swatch" style={{ background: focus.color }} />
              </p>
              <div className="assign">
                {(!assign || assign.status === 'loading') && <p className="loading">Model is classifying this surface…</p>}
                {assign?.status === 'error' && (
                  <p className="error">
                    {assign.error} <button onClick={() => runAssign(focus)}>Retry</button>
                  </p>
                )}
                {assign?.status === 'done' && (
                  <p>
                    Object class: <span className="label-chip">{assign.objectClass}</span>{' '}
                    <span className="muted small">({Math.round(assign.confidence * 100)}%) {assign.reason}</span>
                  </p>
                )}
              </div>
              <button onClick={() => setSkipped((s) => new Set(s).add(focus.id))}>Skip this plane</button>
            </>
          )}
        </section>
        {focus && objectClass && (
          <section className="panel">
            <h3>2 · Recommended proxies</h3>
            {recommendations.length === 0 && <p className="muted">No proxy in the library fits a {objectClass}. Skip the plane or switch to manual mode.</p>}
            <div className="card-grid">
              {recommendations.map((a) => (
                <ProxyCard key={a.id} asset={a} selected={a.id === selectedProxyId}
                  onClick={() => {
                    setSelectedProxyId(a.id); // human_1 select
                    if (!editor.placement) editor.begin(focus);
                  }} />
              ))}
            </div>
          </section>
        )}
        {focus && editor.placement && selectedAsset && (
          <section className="panel">
            <h3>3 · Placement</h3>
            <PlacementControls
              placement={editor.placement}
              planeLabel={focus.id.replace('plane_', 'P')}
              onChange={editor.setPlacement}
              onCancel={() => { editor.cancel(); setSelectedProxyId(null); }}
              onPlace={() => {
                app.addPlacement(selectedAsset.id, editor.placement!); // tool_3 modify
                editor.cancel();
                setSelectedProxyId(null);
              }}
            />
          </section>
        )}
      </aside>
    </div>
  );
}
