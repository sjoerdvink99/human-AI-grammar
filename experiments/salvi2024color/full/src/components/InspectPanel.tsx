import { useMemo, useState } from 'react';
import type { Colormap, Curve, LightnessProfile, ScalarField } from '../types';
import { evaluate } from '../lib/metrics';
import { builtinFields, parseFieldCsv } from '../lib/fields';
import { grayscale, hexToRgb, rgbToHex, simulateCvd, type CvdType } from '../lib/color';
import { MetricChart } from './MetricChart';
import { Gradient } from './Gradient';
import { FieldCanvas } from './FieldCanvas';

const CVD_LABEL: Record<CvdType, string> = { protan: 'Protanopia', deutan: 'Deuteranopia', tritan: 'Tritanopia' };

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="stat" title={hint}>
      <span>{label}</span>
      <b>{value}</b>
      <small>{hint}</small>
    </div>
  );
}

/**
 * P6: [tool evaluate] → perceptual_metrics; [tool translate] → metric_charts*, test_previews*, cvd_preview.
 */
export function InspectPanel({ curve, colormap, profile }: { curve: Curve; colormap: Colormap; profile: LightnessProfile }) {
  const metrics = useMemo(() => evaluate(curve, profile), [curve, profile]);
  // sample_field_1: built-in fields plus any the designer uploads
  const [fields, setFields] = useState<ScalarField[]>(builtinFields);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [cvdFieldType, setCvdFieldType] = useState<CvdType | 'none'>('none');

  const cvdMaps = useMemo(() => {
    const mk = (fn: (hex: string) => string): Colormap => ({ hex: colormap.hex.map(fn) });
    return {
      protan: mk((h) => rgbToHex(simulateCvd(hexToRgb(h), 'protan'))),
      deutan: mk((h) => rgbToHex(simulateCvd(hexToRgb(h), 'deutan'))),
      tritan: mk((h) => rgbToHex(simulateCvd(hexToRgb(h), 'tritan'))),
      gray: mk((h) => rgbToHex(grayscale(hexToRgb(h)))),
    };
  }, [colormap]);

  const previewMap = cvdFieldType === 'none' ? colormap : cvdMaps[cvdFieldType];

  const upload = async (file: File) => {
    try {
      const f = parseFieldCsv(file.name, await file.text());
      setFields((fs) => [...fs, f]);
      setFieldError(null);
    } catch (e) {
      setFieldError(String((e as Error).message ?? e));
    }
  };

  const m = metrics;
  return (
    <div className="inspect">
      <div className="stats">
        <Stat label="Discriminative power" value={`${m.totalLength.toFixed(0)} ΔE`} hint="total CIEDE2000 length along the map; higher = more distinguishable steps" />
        <Stat label="Uniformity" value={`CV ${m.uniformityCV.toFixed(2)}`} hint="variation of perceptual speed; lower = more uniform" />
        <Stat label="Lightness monotonicity" value={`${Math.round(m.lightnessMonotonicity * 100)}%`} hint={`share of steps following the ${profile === 'free' ? 'overall' : profile} lightness profile`} />
        <Stat label="Lightness range" value={`${m.lightnessRange.toFixed(0)} L*`} hint="max − min lightness" />
        <Stat label="Smoothness" value={m.smoothness.toFixed(1)} hint="mean curvature of control points in Lab; lower = smoother" />
        <Stat
          label="Worst CVD length"
          value={`${Math.min(m.cvdLength.protan, m.cvdLength.deutan, m.cvdLength.tritan).toFixed(0)} ΔE`}
          hint={`protan ${m.cvdLength.protan.toFixed(0)}, deutan ${m.cvdLength.deutan.toFixed(0)}, tritan ${m.cvdLength.tritan.toFixed(0)}`}
        />
      </div>

      <div className="charts">
        <MetricChart title="Lightness" unit="L*" t={m.t} values={m.lightness} colormap={colormap} yMax={100} />
        <MetricChart title="Perceptual speed" unit="ΔE2000 per 1%" t={m.t} values={m.speed} colormap={colormap} fmt={(v) => v.toFixed(2)} />
        <MetricChart title="Chroma" unit="C*" t={m.t} values={m.chroma} colormap={colormap} />
      </div>

      <h3>Colour-vision deficiency simulation</h3>
      <div className="cvd">
        <div><span>Normal vision</span><Gradient colormap={colormap} height={22} /></div>
        {(['protan', 'deutan', 'tritan'] as CvdType[]).map((k) => (
          <div key={k}><span>{CVD_LABEL[k]}</span><Gradient colormap={cvdMaps[k]} height={22} /></div>
        ))}
        <div><span>Grayscale (L*)</span><Gradient colormap={cvdMaps.gray} height={22} /></div>
      </div>

      <h3>
        Sample fields
        <label className="inline">
          seen as
          <select value={cvdFieldType} onChange={(e) => setCvdFieldType(e.target.value as CvdType | 'none')}>
            <option value="none">normal vision</option>
            <option value="protan">protanopia</option>
            <option value="deutan">deuteranopia</option>
            <option value="tritan">tritanopia</option>
          </select>
        </label>
        <label className="inline upload">
          upload CSV grid
          <input type="file" accept=".csv,.tsv,.txt" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
      </h3>
      {fieldError && <p className="error">{fieldError}</p>}
      <div className="fields">
        {fields.map((f, i) => (
          <figure key={`${f.name}-${i}`}>
            <FieldCanvas field={f} colormap={previewMap} size={170} />
            <figcaption>{f.name}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
