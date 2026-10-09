import { useEffect, useState } from "react";
import { api } from "../lib/api.ts";
import { fileToDataUrl, textureFromUrl, type TextureImage } from "../lib/image.ts";

const EXTRA = ["scales", "wood", "checker"];

/** [human specify] of a texture image (texture_prompt / segment_prompt): gallery + upload. */
export function TexturePicker({ value, onChange }: { value: TextureImage | null; onChange: (t: TextureImage) => void }) {
  const [gallery, setGallery] = useState<{ name: string; url: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.trainingSet().then(({ pairs }) =>
      setGallery([...pairs.map((p) => ({ name: p.name, url: p.texture })), ...EXTRA.map((n) => ({ name: n, url: `/textures/${n}.png` }))]),
    ).catch((e) => setError(e.message));
  }, []);
  const pick = async (name: string, url: string) => {
    try { setError(null); onChange(await textureFromUrl(name, url)); } catch (e) { setError((e as Error).message); }
  };
  return (
    <div className="texture-picker">
      <div className="gallery">
        {gallery.map((g) => (
          <button key={g.url} className={`thumb ${value?.url === g.url ? "selected" : ""}`} onClick={() => pick(g.name, g.url)} title={g.name}>
            <img src={g.url} alt={g.name} />
            <span>{g.name}</span>
          </button>
        ))}
        <label className="thumb upload" title="Upload a texture image">
          <input type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) pick(f.name.replace(/\.[^.]+$/, ""), await fileToDataUrl(f));
            e.target.value = "";
          }} />
          <span className="plus">＋</span>
          <span>upload</span>
        </label>
      </div>
      {value && !gallery.some((g) => g.url === value.url) && (
        <div className="custom-texture"><img src={value.url} alt="" /> {value.name}</div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

export function MagnificationSlider({ value, onChange, label = "Magnification" }: { value: number; onChange: (v: number) => void; label?: string }) {
  return (
    <label className="slider">
      <span>{label}: <b>{value.toFixed(1)} mm</b> max relief</span>
      <input type="range" min={0} max={8} step={0.1} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
