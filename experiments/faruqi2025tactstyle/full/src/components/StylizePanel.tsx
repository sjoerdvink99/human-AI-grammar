// Process 2 — Stylize a 3D model (whole model).
// [human specify] → [tool_3 modify] → [model generate]~ → [tool_1 modify] → [tool_1 translate] → [tool_1 execute]

import { useMemo, useState } from 'react';
import { ViewItem, Viewer } from './Viewer';
import { api } from '../api';
import { GenerateAdjust, VaeWeights, decodeHeightfield } from '../lib/decoder';
import type { ImageGray, TextureImage } from '../lib/image';
import { exportMesh, textureToDataUrl } from '../lib/io';
import type { Mesh } from '../lib/mesh';
import { colorMesh, displaceMesh } from '../lib/stylize';
import { GrayThumb, MagnificationSlider, Status, TexturePicker } from './common';

export interface StylizeResult {
  colored_mesh: Mesh;
  heightfield: ImageGray;
  adjust: GenerateAdjust;
  stylized_mesh: Mesh;
  magnification: number;
  texture: TextureImage;
}

interface Props {
  original: Mesh | null; // mesh_1 (shown normalised so both sides align)
  prepared: Mesh | null;
  weights: VaeWeights;
  result: StylizeResult | null;
  onResult: (r: StylizeResult | null) => void;
  baseName: string;
}

const tick = () => new Promise((r) => setTimeout(r, 15));

export function StylizePanel({ original, prepared, weights, result, onResult, baseName }: Props) {
  const [texture, setTexture] = useState<TextureImage | null>(null); // texture_prompt
  const [magnification, setMagnification] = useState(1); // magnification
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [variation, setVariation] = useState(0);

  async function stylize(regenerate = false) {
    if (!prepared || !texture) return;
    setError(null);
    try {
      // [tool_3 modify]: prepared_mesh → colored_mesh
      let colored = result?.colored_mesh;
      if (!regenerate || !colored || result?.texture !== texture || result.magnification !== magnification) {
        setBusy('Optimizing vertex colors…');
        await tick();
        colored = colorMesh(prepared, texture, magnification);
      }
      // [model generate]~: texture_prompt + vae_weights → heightfield
      const v = regenerate ? variation + 1 : 0;
      setVariation(v);
      setBusy(regenerate ? 'Regenerating heightfield…' : 'Generating heightfield with the model…');
      const { adjust } = await api.heightfield(textureToDataUrl(texture), weights, v);
      const heightfield = decodeHeightfield(texture.gray, weights, adjust);
      // [tool_1 modify]: colored_mesh + heightfield + magnification → stylized_mesh
      setBusy('Applying surface relief…');
      await tick();
      const stylized = displaceMesh(colored, heightfield, magnification);
      onResult({ colored_mesh: colored, heightfield, adjust, stylized_mesh: stylized, magnification, texture });
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  const stale = result && (result.texture !== texture || result.magnification !== magnification);

  // [tool_1 translate]: stylized_mesh → comparison_preview (side-by-side, shared camera)
  const view: ViewItem[] = useMemo(() => {
    if (result && original) return [{ mesh: original, label: 'Original' }, { mesh: result.stylized_mesh, label: 'Stylized' }];
    if (prepared) return [{ mesh: prepared, label: 'Prepared mesh' }];
    return [];
  }, [result, original, prepared]);

  return (
    <div className="mode">
    <aside className="panel">
      <h2>Stylize the whole model</h2>
      {!prepared && <p className="hint">Load a model first.</p>}

      <section>
        <h3>1 · Texture image</h3>
        <TexturePicker value={texture} onChange={setTexture} />
      </section>

      <section>
        <h3>2 · Magnification</h3>
        <MagnificationSlider value={magnification} onChange={setMagnification} />
      </section>

      <div className="row">
        <button className="primary" disabled={!prepared || !texture || !!busy} onClick={() => stylize(false)}>
          {result ? 'Stylize again' : 'Stylize'}
        </button>
      </div>
      <Status busy={busy} error={error} />

      {result && (
        <section>
          <h3>Heightfield</h3>
          <div className="hf">
            <GrayThumb img={result.heightfield} size={128} title="generated heightfield" />
            <div>
              <p className="small">{result.adjust.rationale}</p>
              <p className="muted small">
                invert {String(result.adjust.invert)} · contrast {result.adjust.contrast.toFixed(2)} · gamma {result.adjust.gamma.toFixed(2)} · smoothing {result.adjust.smoothing}
              </p>
              <button disabled={!!busy} onClick={() => stylize(true)}>Regenerate heightfield</button>
            </div>
          </div>
          {stale && <p className="hint small">Texture or magnification changed — press “Stylize again” to update.</p>}
        </section>
      )}

      {result && (
        <section>
          <h3>Export for 3D printing</h3>
          <div className="row">
            <button onClick={() => exportMesh(result.stylized_mesh, 'stl', `${baseName}-stylized`)}>Export STL</button>
            <button onClick={() => exportMesh(result.stylized_mesh, 'ply', `${baseName}-stylized`)}>Export colored PLY</button>
          </div>
          <p className="hint small">Exported at 80 mm along the longest side, Z up.</p>
        </section>
      )}
    </aside>
    <main><Viewer items={view} /></main>
    </div>
  );
}
