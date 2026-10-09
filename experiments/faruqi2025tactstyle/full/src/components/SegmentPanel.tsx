// Process 3 — Stylize individual segments (loop), and
// Process 4 — Preview and export segmented model.

import { useMemo, useState } from 'react';
import { api } from '../api';
import { VaeWeights, decodeHeightfield } from '../lib/decoder';
import type { ImageGray, TextureImage } from '../lib/image';
import { exportMesh, textureToDataUrl } from '../lib/io';
import { Mesh, vertexCount } from '../lib/mesh';
import { BASE_COLOR, Segmentation, colorMesh, displaceMesh, segmentHardMask, segmentMask, segmentMesh, segmentPalette } from '../lib/stylize';
import { GrayThumb, MagnificationSlider, Status, TexturePicker, TextureThumb } from './common';
import { ViewItem, Viewer } from './Viewer';

interface Applied {
  texture: TextureImage;
  magnification: number;
  heightfield: ImageGray;
  rationale: string;
  variation: number;
}

interface Round {
  prepared: Mesh; // prepared_mesh before this round (kept for undo / regenerate)
  label: number;
  applied: Record<number, Applied>;
}

const tick = () => new Promise((r) => setTimeout(r, 15));

export function SegmentPanel({ prepared: initialPrepared, weights, baseName }: { prepared: Mesh | null; weights: VaeWeights; baseName: string }) {
  // prepared_mesh (updated by each round of the loop); reset when a new model is loaded
  const [source, setSource] = useState<Mesh | null>(null);
  const [prepared, setPrepared] = useState<Mesh | null>(null);
  const [k, setK] = useState(6);
  const [segments, setSegments] = useState<Segmentation | null>(null); // segments*
  const [selected, setSelected] = useState<number | null>(null); // selected_segment
  const [segmentPrompt, setSegmentPrompt] = useState<TextureImage | null>(null); // segment_prompt
  const [segmentMagnification, setSegmentMagnification] = useState(1); // segment_magnification
  const [applied, setApplied] = useState<Record<number, Applied>>({});
  const [history, setHistory] = useState<Round[]>([]);
  const [stage, setStage] = useState<'segment' | 'preview'>('segment');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // reset everything derived when a new model is loaded
  if (initialPrepared !== source) {
    setSource(initialPrepared);
    setPrepared(initialPrepared);
    setSegments(null); setSelected(null); setApplied({}); setHistory([]); setStage('segment');
  }

  async function decompose() {
    if (!prepared) return;
    setBusy('Segmenting mesh…'); setError(null);
    await tick();
    try {
      // [tool_3 decompose]: prepared_mesh → segments*
      const seg = segmentMesh(prepared, k);
      setSegments(seg); setSelected(null);
    } catch (e: any) { setError(e.message); }
    setBusy(null);
  }

  async function applyToSegment(regenerate = false) {
    if (!prepared || !segments || selected === null || !segmentPrompt) return;
    setError(null);
    let base = prepared;
    let prevApplied = applied;
    let variation = 0;
    if (regenerate) {
      const last = history[history.length - 1];
      if (!last || last.label !== selected) return;
      base = last.prepared;
      prevApplied = last.applied;
      variation = (applied[selected]?.variation ?? 0) + 1;
    }
    try {
      const label = selected;
      // [tool_3 modify]: colours of the selected segment → segment_colored_mesh
      setBusy('Optimizing segment colors…');
      await tick();
      const segment_colored_mesh = colorMesh(base, segmentPrompt, segmentMagnification, segmentHardMask(segments, label));
      // [model generate]~: segment_prompt + vae_weights → segment_heightfield
      setBusy(regenerate ? 'Regenerating segment heightfield…' : 'Generating segment heightfield with the model…');
      const { adjust } = await api.heightfield(textureToDataUrl(segmentPrompt), weights, variation);
      const segment_heightfield = decodeHeightfield(segmentPrompt.gray, weights, adjust);
      // [tool_1 modify]: relief on the segment → back to prepared_mesh
      setBusy('Applying surface relief to segment…');
      await tick();
      const next = displaceMesh(segment_colored_mesh, segment_heightfield, segmentMagnification, segmentMask(base, segments, label));
      setHistory([...(regenerate ? history.slice(0, -1) : history), { prepared: base, label, applied: prevApplied }]);
      setApplied({ ...prevApplied, [label]: { texture: segmentPrompt, magnification: segmentMagnification, heightfield: segment_heightfield, rationale: adjust.rationale, variation } });
      setPrepared(next);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setPrepared(last.prepared);
    setApplied(last.applied);
    setHistory(history.slice(0, -1));
  }

  // display colours: segment palette for untextured parts, texture colours for textured ones
  const displayColors = useMemo(() => {
    if (!prepared || !segments || stage === 'preview') return null;
    const n = vertexCount(prepared);
    const out = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) {
      const l = segments.labels[v];
      const textured = !!applied[l];
      const c = textured && prepared.colors ? [prepared.colors[3 * v], prepared.colors[3 * v + 1], prepared.colors[3 * v + 2]] : segmentPalette(l);
      const dim = selected === null || selected === l ? 1 : 0.45;
      for (let j = 0; j < 3; j++) out[3 * v + j] = c[j] * dim;
    }
    return out;
  }, [prepared, segments, applied, selected, stage]);

  // [tool_1 translate]: prepared_mesh + segments* → segment_preview
  const previewColors = useMemo(() => {
    if (!prepared || stage !== 'preview' || prepared.colors) return null;
    return new Float32Array(vertexCount(prepared) * 3).map((_, i) => BASE_COLOR[i % 3]);
  }, [prepared, stage]);

  const view: ViewItem[] = useMemo(() => {
    if (!prepared) return [];
    if (stage === 'preview') return [{ mesh: prepared, colors: previewColors, label: 'Segment preview' }];
    return [{ mesh: prepared, colors: displayColors, label: segments ? 'Click a part to select it' : 'Prepared mesh' }];
  }, [prepared, displayColors, previewColors, stage, segments]);

  const lastRound = history[history.length - 1];
  const sel = selected !== null ? applied[selected] : undefined;

  return (
    <div className="mode">
      <aside className="panel">
        <div className="tabs small">
          <button className={stage === 'segment' ? 'active' : ''} onClick={() => setStage('segment')}>Texture segments</button>
          <button className={stage === 'preview' ? 'active' : ''} disabled={!prepared} onClick={() => setStage('preview')}>Preview &amp; export</button>
        </div>

        {!prepared && <p className="hint">Load a model first.</p>}

        {stage === 'segment' && prepared && (
          <>
            <section>
              <h3>1 · Segment</h3>
              <label className="slider">
                <span>Target parts <b>{k}</b></span>
                <input type="range" min={2} max={16} value={k} onChange={(e) => setK(Number(e.target.value))} />
              </label>
              <div className="row">
                <button className="primary" disabled={!!busy} onClick={decompose}>{segments ? 'Re-segment' : 'Segment mesh'}</button>
              </div>
              {segments && Object.keys(applied).length > 0 && <p className="hint small">Re-segmenting keeps applied relief but resets which parts count as textured.</p>}
            </section>

            {segments && (
              <section>
                <h3>2 · Select a part <span className="muted">({segments.count} parts)</span></h3>
                <div className="seg-list">
                  {segments.sizes.map((size, l) => {
                    const c = segmentPalette(l).map((x) => Math.round(x * 255));
                    return (
                      <button key={l} className={`seg-item ${selected === l ? 'active' : ''}`} onClick={() => setSelected(selected === l ? null : l)}>
                        <span className="swatch" style={{ background: `rgb(${c.join(',')})` }} />
                        Part {l + 1}
                        <span className="muted">{((100 * size) / segments.labels.length).toFixed(0)}%</span>
                        {applied[l] && <TextureThumb tex={applied[l].texture} size={18} />}
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {segments && selected !== null && (
              <section>
                <h3>3 · Texture for part {selected + 1}</h3>
                <TexturePicker value={segmentPrompt} onChange={setSegmentPrompt} />
                <MagnificationSlider value={segmentMagnification} onChange={setSegmentMagnification} />
                <div className="row">
                  <button className="primary" disabled={!segmentPrompt || !!busy} onClick={() => applyToSegment(false)}>Apply to part {selected + 1}</button>
                  {lastRound && lastRound.label === selected && <button disabled={!!busy || !segmentPrompt} onClick={() => applyToSegment(true)}>Regenerate</button>}
                </div>
                {sel && (
                  <div className="hf">
                    <GrayThumb img={sel.heightfield} size={96} title="segment heightfield" />
                    <p className="small">{sel.rationale}</p>
                  </div>
                )}
              </section>
            )}
            <Status busy={busy} error={error} />
            {history.length > 0 && (
              <div className="row">
                <button disabled={!!busy} onClick={undo}>Undo last part ({history.length})</button>
                <button onClick={() => setStage('preview')}>Done — preview</button>
              </div>
            )}
          </>
        )}

        {stage === 'preview' && prepared && (
          <section>
            <h3>Preview and export</h3>
            <p className="hint small">{Object.keys(applied).length} part(s) textured. Orbit the model to review it before exporting.</p>
            <div className="row">
              <button className="primary" onClick={() => exportMesh(prepared, 'stl', `${baseName}-segments`)}>Export STL</button>
              <button onClick={() => exportMesh(prepared, 'ply', `${baseName}-segments`)}>Export colored PLY</button>
            </div>
            <div className="row"><button onClick={() => setStage('segment')}>Back to segments</button></div>
          </section>
        )}
      </aside>
      <main>
        <Viewer items={view} onPick={stage === 'segment' && segments ? (v) => setSelected(segments.labels[v]) : undefined} />
      </main>
    </div>
  );
}
