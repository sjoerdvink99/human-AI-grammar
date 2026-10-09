// Processes 1–5 and 8: create tiles from text or sketch, then refine the current tile by sketch, regions or assets.
import { useRef, useState } from 'react';
import { actions, type Update } from '../App.tsx';
import { CandidateGrid } from '../components/CandidateGrid.tsx';
import { SketchCanvas } from '../components/SketchCanvas.tsx';
import { RegionEditor } from '../components/RegionEditor.tsx';
import { AssetComposer } from '../components/AssetComposer.tsx';
import { useCandidates } from '../useCandidates.ts';
import { svgDataUrl } from '../shared/svg.ts';
import { assetBorderMask, composeCanvas, composeHistory, currentPrompt, currentSvg, regionsToMasks, strokesToSvg } from '../shared/tools.ts';
import type { Placement, Project, RegionSpec, Stroke, TileVersion } from '../shared/types.ts';

type NewMode = 'text' | 'sketch';
type EditMode = 'sketch' | 'regions' | 'asset';

type Meta = { kind: 'new'; prompt: string; source: TileVersion['source'] } | { kind: 'version'; tileId: string; prompt: string; source: TileVersion['source']; note: string };

export function TileStudio({ project, update }: { project: Project; update: Update }) {
  const [newMode, setNewMode] = useState<NewMode>('text');
  const [scenePrompt, setScenePrompt] = useState('');
  const [sketchPrompt, setSketchPrompt] = useState('');
  const [sketch1, setSketch1] = useState<Stroke[]>([]);
  const [editMode, setEditMode] = useState<EditMode>('sketch');
  const [sketch2, setSketch2] = useState<Stroke[]>([]);
  const [regions, setRegions] = useState<RegionSpec[]>([{ description: '', rect: null }]);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [border, setBorder] = useState(24);
  const [assetBlendPrompt, setAssetBlendPrompt] = useState('');
  const cands = useCandidates();
  const lastRun = useRef<() => void>(() => {});

  const tile = project.tiles.find((t) => t.id === project.currentTileId) ?? null;
  const tileSvg = tile ? currentSvg(tile) : '';
  const tilePrompt = tile ? currentPrompt(tile) : '';

  const run = (fn: () => void) => {
    lastRun.current = fn;
    fn();
  };

  // P1 [model generate]~ then P5 [tool compose] history_1 from scene_prompt_1 + tile_candidates_1
  const generateTile = () => {
    const prompt = scenePrompt.trim();
    if (!prompt) return;
    run(async () => {
      const meta: Meta = { kind: 'new', prompt, source: 'generate' };
      const { svgs } = await cands.start('generateTile', `Tile candidates for “${prompt}”`, { scenePrompt: prompt }, meta);
      if (svgs.length) update((p) => ({ ...p, history: composeHistory(p.history, prompt, svgs) }));
    });
  };

  // P2 [model generate]~ from sketch_prompt_1 + sketch_1
  const generateFromSketch = () => {
    if (!sketch1.length) return;
    const prompt = sketchPrompt.trim();
    const sketchSvg = strokesToSvg(sketch1, '#ffffff');
    run(() =>
      cands.start('generateFromSketch', `Candidates from your sketch${prompt ? ` (“${prompt}”)` : ''}`, { sketchPrompt: prompt, sketchSvg }, {
        kind: 'new',
        prompt: prompt || 'sketched scene',
        source: 'sketch',
      } satisfies Meta),
    );
  };

  // P3 [model modify]~ tile_image_1 + scene_prompt_1 + sketch_2
  const modifyWithSketch = () => {
    if (!tile || !sketch2.length) return;
    const input = { tileSvg, scenePrompt: tilePrompt, sketchSvg: strokesToSvg(sketch2) };
    const meta: Meta = { kind: 'version', tileId: tile.id, prompt: tilePrompt, source: 'sketch-modify', note: 'sketch edit' };
    run(() => cands.start('modifyWithSketch', `Sketch edits of ${tile.name}`, input, meta));
  };

  // P4 [tool translate] regions_1 → region_masks_1, then [model modify]~
  const modifyRegions = () => {
    if (!tile) return;
    const masks = regionsToMasks(regions);
    if (!masks.length) return;
    const meta: Meta = {
      kind: 'version',
      tileId: tile.id,
      prompt: tilePrompt,
      source: 'region-modify',
      note: masks.map((m) => m.rects[0].label).join('; '),
    };
    run(() => cands.start('modifyRegions', `Region edits of ${tile.name}`, { tileSvg, scenePrompt: tilePrompt, masks }, meta));
  };

  // P8 composite_canvas_1 + asset_border_1 + asset_blend_prompt_1 → [model modify]~
  const blendAsset = () => {
    if (!tile || !placement) return;
    const asset = project.assets.find((a) => a.id === placement.assetId);
    if (!asset) return;
    const compositeSvg = composeCanvas(tileSvg, asset.svg, placement);
    const borderMask = assetBorderMask(placement, border);
    const meta: Meta = { kind: 'version', tileId: tile.id, prompt: tilePrompt, source: 'asset-blend', note: `asset: ${asset.prompt}` };
    run(() =>
      cands.start('blendAsset', `Blended “${asset.prompt}” into ${tile.name}`, { compositeSvg, border: borderMask, blendPrompt: assetBlendPrompt.trim() }, meta),
    );
  };

  // [human select] one candidate → tile_image (new tile or new version of the current tile)
  const select = (svg: string) => {
    const meta = cands.batch?.meta as Meta | undefined;
    if (!meta) return;
    if (meta.kind === 'new') update((p) => actions.addTile(p, svg, meta.prompt, meta.source));
    else {
      update((p) => actions.addVersion(p, meta.tileId, svg, meta.prompt, meta.source, meta.note));
      if (meta.source === 'sketch-modify') setSketch2([]);
      if (meta.source === 'region-modify') setRegions([{ description: '', rect: null }]);
      if (meta.source === 'asset-blend') setPlacement(null);
    }
    cands.clear();
  };

  return (
    <div className="studio">
      <section className="panel">
        <header>
          <h2>New tile</h2>
          <div className="seg">
            <button className={newMode === 'text' ? 'on' : ''} onClick={() => setNewMode('text')}>
              From text
            </button>
            <button className={newMode === 'sketch' ? 'on' : ''} onClick={() => setNewMode('sketch')}>
              From sketch
            </button>
          </div>
        </header>
        {newMode === 'text' ? (
          <div className="row grow">
            <textarea
              value={scenePrompt}
              onChange={(e) => setScenePrompt(e.target.value)}
              placeholder="Describe a scene, e.g. “misty pine forest on a hillside with a winding river”"
              onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && generateTile()}
            />
            <button className="primary" disabled={!scenePrompt.trim() || cands.busy} onClick={generateTile}>
              Generate tiles
            </button>
          </div>
        ) : (
          <div className="sketch-new">
            <SketchCanvas strokes={sketch1} onChange={setSketch1} />
            <div className="col">
              <textarea value={sketchPrompt} onChange={(e) => setSketchPrompt(e.target.value)} placeholder="What does your sketch show? (optional)" />
              <button className="primary" disabled={!sketch1.length || cands.busy} onClick={generateFromSketch}>
                Generate from sketch
              </button>
            </div>
          </div>
        )}
      </section>

      <CandidateGrid
        batch={cands.batch}
        selectLabel={(cands.batch?.meta as Meta | undefined)?.kind === 'version' ? 'Apply to tile' : 'Use this tile'}
        onSelect={select}
        onRetry={cands.retry}
        onRegenerate={() => lastRun.current()}
        onDiscard={cands.clear}
      />

      {tile ? (
        <section className="panel">
          <header>
            <h2>
              {tile.name} <span className="small">— “{tilePrompt}”</span>
            </h2>
            <div className="seg">
              <button className={editMode === 'sketch' ? 'on' : ''} onClick={() => setEditMode('sketch')}>
                Sketch over
              </button>
              <button className={editMode === 'regions' ? 'on' : ''} onClick={() => setEditMode('regions')}>
                Edit regions
              </button>
              <button className={editMode === 'asset' ? 'on' : ''} onClick={() => setEditMode('asset')}>
                Place asset
              </button>
            </div>
          </header>

          {editMode === 'sketch' && (
            <div className="edit">
              <SketchCanvas strokes={sketch2} onChange={setSketch2} background={tileSvg} />
              <div className="side">
                <p className="hint">Draw on the tile where you want something added or changed. Colours hint at materials.</p>
                <button className="primary" disabled={!sketch2.length || cands.busy} onClick={modifyWithSketch}>
                  Apply sketch
                </button>
              </div>
            </div>
          )}
          {editMode === 'regions' && (
            <div className="edit">
              <RegionEditor tileSvg={tileSvg} regions={regions} onChange={setRegions} />
              <button className="primary" disabled={!regionsToMasks(regions).length || cands.busy} onClick={modifyRegions}>
                Repaint regions
              </button>
            </div>
          )}
          {editMode === 'asset' && (
            <div className="edit">
              <AssetComposer tileSvg={tileSvg} assets={project.assets} placement={placement} onPlacement={setPlacement} border={border} onBorder={setBorder} />
              <div className="row grow">
                <input value={assetBlendPrompt} onChange={(e) => setAssetBlendPrompt(e.target.value)} placeholder="How should it blend? e.g. “standing in tall grass, evening light”" />
                <button className="primary" disabled={!placement || cands.busy} onClick={blendAsset}>
                  Blend asset
                </button>
              </div>
            </div>
          )}

          <div className="versions">
            <span className="small">Versions:</span>
            {tile.versions.map((v, i) => (
              <button
                key={i}
                className={`thumb-btn ${i === tile.current ? 'on' : ''}`}
                title={`v${i + 1} · ${v.source}${v.note ? ` · ${v.note}` : ''}`}
                onClick={() => update((p) => ({ ...p, tiles: p.tiles.map((t) => (t.id === tile.id ? { ...t, current: i } : t)) }))}
              >
                <img src={svgDataUrl(v.svg)} alt={`v${i + 1}`} />
                <span>v{i + 1}</span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="panel empty">
          <p>No tile selected. Generate one above or pick one from the library.</p>
        </section>
      )}
    </div>
  );
}
