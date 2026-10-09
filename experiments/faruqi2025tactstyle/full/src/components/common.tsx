import { useMemo, useRef, useSyncExternalStore } from 'react';
import type { ImageGray, TextureImage } from '../lib/image';
import { grayToDataUrl, textureFromFile, textureToDataUrl } from '../lib/io';
import { FEATURE_NAMES, VaeWeights } from '../lib/decoder';
import { PROMPT_KINDS, generatePair } from '../lib/samples';

export function TextureThumb({ tex, size = 72, title }: { tex: TextureImage; size?: number; title?: string }) {
  const url = useMemo(() => textureToDataUrl(tex), [tex]);
  return <img className="thumb" src={url} width={size} height={size} title={title ?? tex.name} alt={tex.name} />;
}

export function GrayThumb({ img, size = 72, title }: { img: ImageGray; size?: number; title?: string }) {
  const url = useMemo(() => grayToDataUrl(img), [img]);
  return <img className="thumb" src={url} width={size} height={size} title={title} alt={title ?? 'heightfield'} />;
}

let promptSamples: TextureImage[] | null = null;
export function samplePrompts(): TextureImage[] {
  if (!promptSamples) promptSamples = PROMPT_KINDS.map((k, i) => generatePair(k, 101 + i).texture);
  return promptSamples;
}

/** [human specify] texture image: built-in samples or an uploaded photo. */
export function TexturePicker({ value, onChange }: { value: TextureImage | null; onChange: (t: TextureImage) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [uploads, setUploads] = useUploads();
  const all = [...uploads, ...samplePrompts()];
  return (
    <div className="picker">
      <div className="picker-grid">
        {all.map((t, i) => (
          <button key={i} className={`picker-item ${value === t ? 'active' : ''}`} onClick={() => onChange(t)} title={t.name}>
            <TextureThumb tex={t} size={56} />
            <span>{t.name}</span>
          </button>
        ))}
        <button className="picker-item upload" onClick={() => input.current?.click()}>
          <span className="plus">+</span>
          <span>Upload image</span>
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const t = await textureFromFile(f);
          setUploads([t, ...uploads]);
          onChange(t);
          e.target.value = '';
        }}
      />
    </div>
  );
}

// uploaded textures are shared between pickers
let uploadsStore: TextureImage[] = [];
const listeners = new Set<() => void>();
function useUploads(): [TextureImage[], (u: TextureImage[]) => void] {
  const v = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => uploadsStore);
  return [v, (u) => { uploadsStore = u; listeners.forEach((l) => l()); }];
}

export function MagnificationSlider({ value, onChange, label = 'Texture magnification' }: { value: number; onChange: (v: number) => void; label?: string }) {
  return (
    <label className="slider">
      <span>{label} <b>{value.toFixed(2)}×</b></span>
      <input type="range" min={0.25} max={4} step={0.05} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/** (vae_weights: artifact numeric) shown as bars. */
export function WeightsBars({ w, compare }: { w: VaeWeights; compare?: number[] }) {
  const max = Math.max(1, ...w.weights.map(Math.abs), ...(compare ?? []).map(Math.abs));
  return (
    <div className="bars">
      {FEATURE_NAMES.map((n, i) => (
        <div className="bar-row" key={n}>
          <span className="bar-name">{n}</span>
          <div className="bar-track">
            <div className="bar-zero" />
            <div
              className={`bar ${w.weights[i] < 0 ? 'neg' : 'pos'}`}
              style={{ left: `${50 + Math.min(0, w.weights[i] / max) * 50}%`, width: `${(Math.abs(w.weights[i]) / max) * 50}%` }}
            />
            {compare && <div className="bar-tick" style={{ left: `${50 + (compare[i] / max) * 50}%` }} title={`probe ${compare[i].toFixed(2)}`} />}
          </div>
          <span className="bar-val">{w.weights[i].toFixed(2)}</span>
        </div>
      ))}
      <div className="bar-meta">
        gamma {w.gamma.toFixed(2)} · smoothing {w.smoothing}
        {w.loss !== undefined && <> · training MSE {w.loss.toFixed(4)}</>}
        {' · '}{w.source === 'trained' ? `fine-tuned on ${w.trainedOn ?? '?'} pairs` : 'default (untrained)'}
      </div>
    </div>
  );
}

export function Status({ busy, error, children }: { busy?: string | null; error?: string | null; children?: React.ReactNode }) {
  if (error) return <div className="status error">{error}</div>;
  if (busy) return <div className="status busy"><span className="spinner" />{busy}</div>;
  return children ? <div className="status">{children}</div> : null;
}
