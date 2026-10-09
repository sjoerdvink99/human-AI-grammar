// The tile editor: P1–P4, P6–P8. The tile image is the main artifact on the stage;
// mode tabs choose how the next generation is specified.
import { useEffect, useRef, useState } from 'react';
import { REGION_COLORS, useStore, type EditorMode } from '../store';
import { buildRequest } from '../requests';
import { strokesToMask, svgDataUrl, uid } from '../tools';
import type { GenInputs, Mask, Placement, Tile } from '../types';
import { TILE_SIZE } from '../types';
import { CandidateGallery } from './CandidateGallery';
import { Stage, StrokeLayer, toLocal } from './Stage';

const SKETCH_COLORS = ['#222222', '#7a4b2a', '#2f7d32', '#1e88e5', '#90caf9', '#fdd835', '#e53935', '#ffffff'];
const DISPLAY = 512;

function MaskLayer({ mask, color }: { mask: Mask; color: string }) {
  return (
    <g pointerEvents="none" fill={color} opacity={0.45}>
      {mask.rects.map((r, i) => <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} />)}
    </g>
  );
}

export function Editor({ tile }: { tile: Tile }) {
  const { editor, patchEditor, setScenePrompt, renameTile, runGeneration, project } = useStore();
  const [brush, setBrush] = useState(6);
  const [color, setColor] = useState(SKETCH_COLORS[0]);
  const [showMasks, setShowMasks] = useState(false);
  const [blendTool, setBlendTool] = useState<'move' | 'border'>('move');
  const [error, setError] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<{ kind: 'move' | 'resize'; dx: number; dy: number } | null>(null);

  const node = tile.history.find((h) => h.id === tile.selectedNodeId);
  const mode = editor.mode;
  const hasImage = !!tile.image;
  const sketchRefine = mode === 'sketch' && hasImage && editor.sketchOverTile;
  const busy = !!node?.candidates.some((c) => c.status === 'pending');

  useEffect(() => setError(null), [mode, tile.id]);
  useEffect(() => { if (mode === 'sketch') setBrush(6); if (mode === 'regions' || mode === 'blend') setBrush(28); }, [mode]);

  const generate = (inputs: GenInputs) => {
    setError(null);
    try {
      const { op, post } = buildRequest(inputs, project.assets);
      void runGeneration(tile.id, inputs, op, post);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // ---- per-mode request assembly (state before each model step) ----
  const genText = () => generate({ kind: 'text', prompt: tile.scenePrompt.trim() });
  const genBranch = () => generate({ kind: 'branch', prompt: tile.scenePrompt.trim(), previousPrompt: editor.restoredPrompt, baseImage: tile.image });
  const genSketch = () =>
    sketchRefine
      ? generate({ kind: 'sketch-refine', prompt: tile.scenePrompt.trim(), baseImage: tile.image, sketch: editor.sketch })
      : generate({ kind: 'sketch', prompt: tile.scenePrompt.trim(), sketch: editor.sketch });
  const genRegions = () => {
    const regions = editor.regions.filter((r) => r.strokes.length || r.description.trim());
    if (regions.some((r) => !r.description.trim() || !r.strokes.length)) return setError('Each region needs both a description and a painted area.');
    if (!regions.length) return setError('Describe at least one element and paint where it should go.');
    generate({ kind: 'regions', prompt: tile.scenePrompt.trim(), baseImage: tile.image, regions });
  };
  const genAsset = () => generate({ kind: 'asset', prompt: editor.assetPrompt.trim() });
  const genBlend = () => {
    if (!editor.placement) return setError('Drag an asset from the library onto the tile first.');
    if (!editor.border.length) return setError('Paint the border area around the asset that should be blended.');
    generate({ kind: 'asset-blend', prompt: editor.blendPrompt.trim(), scenePrompt: tile.scenePrompt, baseImage: tile.image, placement: editor.placement, border: editor.border });
  };

  const regenerate = node ? () => generate(node.inputs) : undefined;

  // ---- stage content ----
  const activeRegion = editor.regions.find((r) => r.id === editor.activeRegionId);
  const placementAsset = editor.placement && project.assets.find((a) => a.id === editor.placement!.assetId);
  const assetNodeImage = node?.inputs.kind === 'asset' ? node.candidates.find((c) => c.id === node.chosenId)?.svg : undefined;
  const showTileImage = hasImage && mode !== 'asset' && !(mode === 'sketch' && !editor.sketchOverTile);

  const paint =
    mode === 'sketch'
      ? { color, width: brush, onStroke: (s: never) => patchEditor({ sketch: [...editor.sketch, s] }) }
      : mode === 'regions' && hasImage && activeRegion
        ? { color: activeRegion.color, width: brush, onStroke: (s: never) => patchEditor({ regions: editor.regions.map((r) => (r.id === activeRegion.id ? { ...r, strokes: [...r.strokes, s] } : r)) }) }
        : mode === 'blend' && hasImage && blendTool === 'border' && editor.placement
          ? { color: '#ff00aa', width: brush, onStroke: (s: never) => patchEditor({ border: [...editor.border, s] }) }
          : undefined;

  const startDrag = (kind: 'move' | 'resize') => (e: React.PointerEvent) => {
    if (!svgRef.current || !editor.placement || blendTool !== 'move') return;
    e.stopPropagation();
    const p = toLocal(svgRef.current, e);
    const pl = editor.placement;
    drag.current = { kind, dx: p.x - (kind === 'move' ? pl.x : pl.x + pl.w), dy: p.y - (kind === 'move' ? pl.y : pl.y + pl.h) };
    const move = (ev: PointerEvent) => {
      if (!drag.current || !svgRef.current) return;
      const q = toLocal(svgRef.current, ev);
      const cur = useStore.getState().editor.placement!;
      if (drag.current.kind === 'move') patchEditor({ placement: { ...cur, x: q.x - drag.current.dx, y: q.y - drag.current.dy } });
      else {
        const w = Math.max(24, q.x - drag.current.dx - cur.x);
        patchEditor({ placement: { ...cur, w, h: w } });
      }
    };
    const up = () => { drag.current = null; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const tabs: [EditorMode, string][] = [['text', 'Text'], ['sketch', 'Sketch'], ['regions', 'Paint regions'], ['blend', 'Blend asset'], ['asset', 'New asset']];

  return (
    <div className="editor">
      <div className="editor-head">
        <input className="tile-name" value={tile.name} onChange={(e) => renameTile(tile.id, e.target.value)} />
        <div className="tabs">
          {tabs.map(([m, label]) => (
            <button key={m} className={mode === m ? 'tab on' : 'tab'} onClick={() => patchEditor({ mode: m })}>{label}</button>
          ))}
        </div>
      </div>

      <div className="editor-body">
        <div className="stage-wrap">
          <Stage w={TILE_SIZE} h={TILE_SIZE} display={DISPLAY} paint={paint as never} svgRef={svgRef}
            onDrop={mode === 'blend' && hasImage ? (p, e) => {
              const assetId = e.dataTransfer.getData('text/asset-id');
              if (!assetId) return;
              const size = 180;
              const placement: Placement = { assetId, x: p.x - size / 2, y: p.y - size / 2, w: size, h: size };
              patchEditor({ placement, border: [] });
              setBlendTool('move');
            } : undefined}>
            {showTileImage && <image href={svgDataUrl(tile.image!)} width={TILE_SIZE} height={TILE_SIZE} />}
            {mode === 'asset' && assetNodeImage && <image href={svgDataUrl(assetNodeImage)} width={TILE_SIZE} height={TILE_SIZE} />}
            {mode === 'sketch' && <StrokeLayer strokes={editor.sketch} />}
            {mode === 'regions' && editor.regions.map((r) =>
              showMasks
                ? <MaskLayer key={r.id} mask={strokesToMask(r.strokes)} color={r.color} />
                : <StrokeLayer key={r.id} strokes={r.strokes} opacity={0.5} />)}
            {mode === 'blend' && editor.placement && placementAsset && (
              <g>
                <image href={svgDataUrl(placementAsset.svg)} x={editor.placement.x} y={editor.placement.y} width={editor.placement.w} height={editor.placement.h}
                  style={{ cursor: blendTool === 'move' ? 'move' : undefined }} onPointerDown={startDrag('move')} />
                {blendTool === 'move' && <>
                  <rect x={editor.placement.x} y={editor.placement.y} width={editor.placement.w} height={editor.placement.h} fill="none" stroke="#08f" strokeDasharray="6 4" pointerEvents="none" />
                  <rect x={editor.placement.x + editor.placement.w - 8} y={editor.placement.y + editor.placement.h - 8} width={16} height={16} fill="#08f"
                    style={{ cursor: 'nwse-resize' }} onPointerDown={startDrag('resize')} />
                </>}
                {showMasks ? <MaskLayer mask={strokesToMask(editor.border)} color="#ff00aa" /> : <StrokeLayer strokes={editor.border} opacity={0.45} />}
              </g>
            )}
          </Stage>
          {!showTileImage && mode !== 'sketch' && mode !== 'asset' && <div className="stage-hint">This tile has no image yet — start with Text or Sketch.</div>}
        </div>

        <div className="controls">
          {mode !== 'asset' && mode !== 'blend' && (
            <label className="field">
              <span>{mode === 'sketch' && !sketchRefine ? 'Sketch description (sketch_prompt)' : 'Scene description (scene_prompt)'}</span>
              <textarea rows={4} value={tile.scenePrompt} placeholder="e.g. a misty fishing village on stilts at the edge of a lagoon"
                onChange={(e) => setScenePrompt(tile.id, e.target.value)} />
            </label>
          )}

          {mode === 'text' && (
            <div className="actions">
              <button className="primary" disabled={!tile.scenePrompt.trim()} onClick={genText}>Generate tile</button>
              {editor.restoredPrompt !== undefined && hasImage && (
                <button disabled={!tile.scenePrompt.trim() || tile.scenePrompt.trim() === editor.restoredPrompt.trim()} onClick={genBranch}
                  title="Edit the description of the restored node, then generate alternatives from its image">
                  Generate alternatives from selected node
                </button>
              )}
              {editor.restoredPrompt !== undefined && hasImage && <p className="muted small">Restored from history. Change the description to branch alternatives from this image.</p>}
            </div>
          )}

          {mode === 'sketch' && (
            <>
              {hasImage && (
                <label className="check">
                  <input type="checkbox" checked={editor.sketchOverTile} onChange={(e) => patchEditor({ sketchOverTile: e.target.checked, sketch: [] })} />
                  Draw over the current tile (refine) — otherwise start from a blank canvas
                </label>
              )}
              <div className="swatches">
                {SKETCH_COLORS.map((c) => <button key={c} className={'swatch' + (c === color ? ' on' : '')} style={{ background: c }} onClick={() => setColor(c)} />)}
              </div>
              <label className="field row"><span>Brush</span><input type="range" min={2} max={40} value={brush} onChange={(e) => setBrush(+e.target.value)} /></label>
              <div className="actions">
                <button className="ghost" disabled={!editor.sketch.length} onClick={() => patchEditor({ sketch: editor.sketch.slice(0, -1) })}>Undo stroke</button>
                <button className="ghost" disabled={!editor.sketch.length} onClick={() => patchEditor({ sketch: [] })}>Clear</button>
              </div>
              <div className="actions">
                <button className="primary" disabled={!editor.sketch.length || !tile.scenePrompt.trim()} onClick={genSketch}>
                  {sketchRefine ? 'Refine tile with sketch' : 'Generate from sketch'}
                </button>
              </div>
            </>
          )}

          {mode === 'regions' && (
            <>
              <p className="muted small">Describe each element, select it, and paint where it should appear on the tile.</p>
              {editor.regions.map((r, idx) => (
                <div key={r.id} className={'region' + (r.id === editor.activeRegionId ? ' on' : '')} onClick={() => patchEditor({ activeRegionId: r.id })}>
                  <span className="region-dot" style={{ background: r.color }} />
                  <input value={r.description} placeholder={`element ${idx + 1}, e.g. a stone lighthouse`}
                    onChange={(e) => patchEditor({ regions: editor.regions.map((x) => (x.id === r.id ? { ...x, description: e.target.value } : x)) })} />
                  <button className="ghost small" title="clear painted area" onClick={(e) => { e.stopPropagation(); patchEditor({ regions: editor.regions.map((x) => (x.id === r.id ? { ...x, strokes: [] } : x)) }); }}>⌫</button>
                  {editor.regions.length > 1 && (
                    <button className="ghost small" title="remove" onClick={(e) => { e.stopPropagation(); const rest = editor.regions.filter((x) => x.id !== r.id); patchEditor({ regions: rest, activeRegionId: rest[0].id }); }}>✕</button>
                  )}
                </div>
              ))}
              <button className="ghost" onClick={() => {
                const r = { id: uid('r'), description: '', color: REGION_COLORS[editor.regions.length % REGION_COLORS.length], strokes: [] };
                patchEditor({ regions: [...editor.regions, r], activeRegionId: r.id });
              }}>+ Add region</button>
              <label className="field row"><span>Brush</span><input type="range" min={8} max={80} value={brush} onChange={(e) => setBrush(+e.target.value)} /></label>
              <label className="check"><input type="checkbox" checked={showMasks} onChange={(e) => setShowMasks(e.target.checked)} /> Show binary masks</label>
              <div className="actions"><button className="primary" disabled={!hasImage} onClick={genRegions}>Generate into regions</button></div>
            </>
          )}

          {mode === 'blend' && (
            <>
              <p className="muted small">1. Drag an asset from the library (left) onto the tile, move and resize it. 2. Paint the border area to blend. 3. Describe how it should fit.</p>
              <div className="tabs small">
                <button className={blendTool === 'move' ? 'tab on' : 'tab'} onClick={() => setBlendTool('move')}>Move / resize</button>
                <button className={blendTool === 'border' ? 'tab on' : 'tab'} disabled={!editor.placement} onClick={() => setBlendTool('border')}>Paint border</button>
              </div>
              {blendTool === 'border' && <label className="field row"><span>Brush</span><input type="range" min={8} max={80} value={brush} onChange={(e) => setBrush(+e.target.value)} /></label>}
              <div className="actions">
                <button className="ghost" disabled={!editor.border.length} onClick={() => patchEditor({ border: editor.border.slice(0, -1) })}>Undo border stroke</button>
                <button className="ghost" disabled={!editor.placement} onClick={() => patchEditor({ placement: undefined, border: [] })}>Remove asset</button>
              </div>
              <label className="check"><input type="checkbox" checked={showMasks} onChange={(e) => setShowMasks(e.target.checked)} /> Show border mask</label>
              <label className="field">
                <span>How should it fit? (asset_blend_prompt)</span>
                <textarea rows={3} value={editor.blendPrompt} placeholder="e.g. the tower stands on the cliff, its base hidden by rocks and moss"
                  onChange={(e) => patchEditor({ blendPrompt: e.target.value })} />
              </label>
              <div className="actions"><button className="primary" disabled={!hasImage || !editor.blendPrompt.trim()} onClick={genBlend}>Blend asset into tile</button></div>
            </>
          )}

          {mode === 'asset' && (
            <>
              <p className="muted small">Creates a new branch in this tile's history with a cleared canvas. Chosen candidates go to the asset library.</p>
              <label className="field">
                <span>Asset description (asset_prompt)</span>
                <textarea rows={4} value={editor.assetPrompt} placeholder="e.g. a crooked wizard tower with a glowing window"
                  onChange={(e) => patchEditor({ assetPrompt: e.target.value })} />
              </label>
              <div className="actions"><button className="primary" disabled={!editor.assetPrompt.trim()} onClick={genAsset}>Generate asset</button></div>
            </>
          )}

          {busy && <p className="muted small"><span className="spinner inline" /> The model is painting candidates (this can take a minute)…</p>}
          {error && <p className="error">{error}</p>}
        </div>
      </div>

      <CandidateGallery tileId={tile.id} node={node} onRegenerate={regenerate} />
    </div>
  );
}
