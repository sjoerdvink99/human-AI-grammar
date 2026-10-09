// Process 2 — manual authoring.
// camera_feed + virtual_scene + proxy_library -> [tool_1 extract] planes* -> [human_1 select] selected_proxy_2
// -> [human_1 specify] placement_2 -> [tool_3 modify] virtual_scene (loop)
import { useEffect, useState } from 'react';
import type { AppState } from '../state.ts';
import { SceneView, type SpriteSpec } from './SceneView.tsx';
import { PlacementControls, ProxyCard, SceneToolbar, usePlacementEditor, usePlanes } from './placement.tsx';

export function AuthorManual({ app }: { app: AppState }) {
  const feed = app.cameraFeed;
  const { planes, busy } = usePlanes(feed); // tool_1 extract
  const [selectedProxyId, setSelectedProxyId] = useState<string | null>(null); // selected_proxy_2
  const editor = usePlacementEditor(planes, null);

  useEffect(() => {
    editor.cancel();
    setSelectedProxyId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [feed]);

  if (!feed) return <p className="muted">Choose a camera feed first.</p>;
  const selectedAsset = app.proxyLibrary.find((a) => a.id === selectedProxyId) ?? null;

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
          planes={planes} highlightPlaneId={editor.placement?.planeId} sprites={sprites}
          cursor={editor.placement ? (editor.dragging ? 'grabbing' : 'grab') : 'default'}
          {...editor.handlers}
        />
        <SceneToolbar count={app.virtualScene.placements.length} onUndo={app.undoScene} canUndo={app.canUndo} onClear={app.clearScene} />
        <p className="muted small">{busy ? 'Extracting planes…' : `${planes.length} planes extracted. Proxies snap to the plane under them.`}</p>
      </div>
      <aside className="side">
        <section className="panel">
          <h3>Proxy library</h3>
          <div className="card-grid">
            {app.proxyLibrary.map((a) => (
              <ProxyCard key={a.id} asset={a} selected={a.id === selectedProxyId} note={`fits ${a.fits.join(', ')}`}
                onClick={() => {
                  setSelectedProxyId(a.id); // human_1 select
                  if (!editor.placement && planes[0]) editor.begin(planes[0]);
                }} />
            ))}
          </div>
        </section>
        {editor.placement && selectedAsset && (
          <section className="panel">
            <h3>Placement</h3>
            <PlacementControls
              placement={editor.placement}
              planeLabel={editor.placement.planeId.replace('plane_', 'P')}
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
