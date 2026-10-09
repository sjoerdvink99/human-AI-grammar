import { useMemo, useState } from 'react';
import { CVD_LABELS, CVD_TYPES, simulateCvd } from '../color/cvd';
import { formatExport } from '../tools/export';
import { SAMPLE_FIELDS, parseFieldCsv, sineRamp } from '../tools/sampleField';
import type { Colormap, ExportRequest, PerceptualMetrics, RgbControlPoint, SampleField } from '../types';
import { ColormapBar } from './ColormapBar';
import { FieldCanvas } from './FieldCanvas';

interface Props {
  selectedColormap: Colormap;
  sampleField: SampleField;
  onSampleField: (f: SampleField) => void;
  metrics: PerceptualMetrics | null;
  exportRequest: ExportRequest;
  onExportRequest: (r: ExportRequest) => void;
  /** process 6 — human specify (export) */
  onExport: () => void;
  rgbControlPoints: RgbControlPoint[] | null;
}

function LineChart({ values, yMax, label, color = '#3b6fd4' }: { values: number[]; yMax?: number; label: string; color?: string }) {
  const W = 300;
  const H = 130;
  const P = 26;
  const max = yMax ?? Math.max(...values, 1e-6) * 1.15;
  const x = (i: number) => P + (i / (values.length - 1)) * (W - P - 8);
  const y = (v: number) => H - P - (v / max) * (H - P - 10);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`}>
        <line x1={P} x2={W - 8} y1={H - P} y2={H - P} className="axis" />
        <line x1={P} x2={P} y1={10} y2={H - P} className="axis" />
        {[0, max / 2, max].map((v) => (
          <text key={v} x={P - 4} y={y(v) + 4} textAnchor="end" className="tick">{v.toFixed(v < 10 ? 1 : 0)}</text>
        ))}
        <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={color} strokeWidth={2} />
        <text x={(W + P) / 2} y={H - 6} textAnchor="middle" className="tick">position t</text>
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

function BarChart({ data, label }: { data: { name: string; value: number }[]; label: string }) {
  const W = 300;
  const rowH = 24;
  const max = Math.max(...data.map((d) => d.value), 1e-6);
  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${data.length * rowH + 8}`}>
        {data.map((d, i) => (
          <g key={d.name} transform={`translate(0 ${i * rowH + 4})`}>
            <text x={88} y={14} textAnchor="end" className="tick">{d.name}</text>
            <rect x={94} y={3} height={14} width={(d.value / max) * (W - 140)} rx={2} fill="#3b6fd4" />
            <text x={98 + (d.value / max) * (W - 140)} y={14} className="tick">{d.value.toFixed(0)}</text>
          </g>
        ))}
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}

const pct = (v: number) => `${(v * 100).toFixed(0)}%`;

/** Process 6: evaluate the refined colormap, preview it, and export RGB control points. */
export function EvaluateView(p: Props) {
  const [csvError, setCsvError] = useState<string | null>(null);
  const ramp = useMemo(() => sineRamp(), []);
  const m = p.metrics;
  const file = useMemo(
    () => (p.rgbControlPoints ? formatExport(p.rgbControlPoints, p.exportRequest) : null),
    [p.rgbControlPoints, p.exportRequest],
  );
  const href = useMemo(
    () => (file ? URL.createObjectURL(new Blob([file.text], { type: file.mime })) : undefined),
    [file],
  );
  const setReq = <K extends keyof ExportRequest>(k: K, v: ExportRequest[K]) =>
    p.onExportRequest({ ...p.exportRequest, [k]: v });

  return (
    <section className="view">
      <h2>Evaluate &amp; export</h2>
      <div className="row">
        <label className="inline">
          Sample field{' '}
          <select
            value={SAMPLE_FIELDS[p.sampleField.name] ? p.sampleField.name : ''}
            onChange={(e) => SAMPLE_FIELDS[e.target.value] && p.onSampleField(SAMPLE_FIELDS[e.target.value]())}
          >
            {Object.keys(SAMPLE_FIELDS).map((k) => (
              <option key={k}>{k}</option>
            ))}
            {!SAMPLE_FIELDS[p.sampleField.name] && <option value="">{p.sampleField.name}</option>}
          </select>
        </label>
        <label className="inline">
          or upload CSV grid{' '}
          <input
            type="file"
            accept=".csv,.txt"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                p.onSampleField(parseFieldCsv(f.name, await f.text()));
                setCsvError(null);
              } catch (err) {
                setCsvError((err as Error).message);
              }
            }}
          />
        </label>
        {csvError && <span className="error">{csvError}</span>}
      </div>

      {m && (
        <>
          <h3>Perceptual metrics</h3>
          <div className="metrics">
            <Metric name="Perceptual uniformity" value={pct(m.uniformity)} score={m.uniformity} hint="1 − coefficient of variation of ΔE2000 steps" />
            <Metric name="Discriminative power" value={`${m.discriminativePower.toFixed(0)} ΔE`} score={Math.min(1, m.discriminativePower / 150)} hint="total ΔE2000 path length" />
            <Metric name="Lightness monotonicity" value={pct(m.lightnessMonotonicity)} score={m.lightnessMonotonicity} hint="share of steps in the dominant lightness direction (per half for diverging)" />
            <Metric name="CVD retention (worst)" value={pct(m.cvdMinRetention)} score={m.cvdMinRetention} hint="path length under the worst CVD simulation / normal" />
            <Metric name="Field faithfulness" value={m.fieldFaithfulness.toFixed(2)} score={Math.max(0, m.fieldFaithfulness)} hint="correlation of data differences and colour differences on the sample field" />
            <Metric name="Out of sRGB gamut" value={pct(m.outOfGamutFraction)} score={1 - m.outOfGamutFraction} hint="share of the curve that had to be chroma-clipped" />
          </div>
          <div className="charts">
            <LineChart values={m.stepDeltaE} label="ΔE2000 between consecutive samples (flat = uniform)" />
            <LineChart values={m.lightness} yMax={100} label="Lightness L* profile" color="#444" />
            <BarChart
              data={[
                { name: 'Normal', value: m.cvdPathLength.normal },
                ...CVD_TYPES.map((t) => ({ name: CVD_LABELS[t], value: m.cvdPathLength[t] })),
              ]}
              label="Discriminative power under CVD simulation (ΔE)"
            />
          </div>
        </>
      )}

      <h3>Test previews</h3>
      <div className="previews">
        <figure>
          <FieldCanvas field={p.sampleField} colors={p.selectedColormap.colors} />
          <figcaption>{p.sampleField.name}</figcaption>
        </figure>
        <figure>
          <FieldCanvas field={ramp} colors={p.selectedColormap.colors} />
          <figcaption>Sine-ramp test (ripples should stay visible across the whole width)</figcaption>
        </figure>
        <figure>
          <FieldCanvas field={p.sampleField} colors={p.selectedColormap.colors} cvd="deutan" />
          <figcaption>{p.sampleField.name} — deuteranopia</figcaption>
        </figure>
      </div>

      <h3>Colour-vision-deficiency preview</h3>
      <div className="cvd">
        <div className="cvd-row">
          <span>Normal</span>
          <ColormapBar colors={p.selectedColormap.colors} height={24} />
        </div>
        {CVD_TYPES.map((t) => (
          <div className="cvd-row" key={t}>
            <span>{CVD_LABELS[t]}</span>
            <ColormapBar colors={p.selectedColormap.colors.map((c) => simulateCvd(c, t))} height={24} />
          </div>
        ))}
      </div>

      <h3>Export</h3>
      <div className="row export-form">
        <label className="inline">
          Name <input value={p.exportRequest.name} onChange={(e) => setReq('name', e.target.value)} />
        </label>
        <label className="inline">
          Format{' '}
          <select value={p.exportRequest.format} onChange={(e) => setReq('format', e.target.value as ExportRequest['format'])}>
            <option value="csv">CSV</option>
            <option value="json">JSON</option>
            <option value="paraview">ParaView XML</option>
            <option value="matplotlib">matplotlib (Python)</option>
          </select>
        </label>
        <label className="inline">
          Control points{' '}
          <input type="number" min={2} max={1024} value={p.exportRequest.count} onChange={(e) => setReq('count', +e.target.value)} />
        </label>
        <label className="inline">
          Range{' '}
          <select value={p.exportRequest.range} onChange={(e) => setReq('range', e.target.value as ExportRequest['range'])}>
            <option value="0-1">0–1</option>
            <option value="0-255">0–255</option>
          </select>
        </label>
        <button className="primary" onClick={p.onExport}>
          Export RGB control points
        </button>
      </div>
      {p.rgbControlPoints && file && (
        <div className="export-out">
          <a className="button" href={href} download={file.filename}>
            Download {file.filename}
          </a>
          <button onClick={() => navigator.clipboard?.writeText(file.text)}>Copy</button>
          <table className="rgb-table">
            <thead>
              <tr>
                <th />
                <th>t</th>
                <th>r</th>
                <th>g</th>
                <th>b</th>
              </tr>
            </thead>
            <tbody>
              {p.rgbControlPoints.map((r, i) => {
                const s = p.exportRequest.range === '0-255' ? 1 : 255;
                return (
                  <tr key={i}>
                    <td>
                      <i className="sw" style={{ background: `rgb(${r.r * s},${r.g * s},${r.b * s})` }} />
                    </td>
                    <td>{r.t}</td>
                    <td>{r.r}</td>
                    <td>{r.g}</td>
                    <td>{r.b}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Metric({ name, value, score, hint }: { name: string; value: string; score: number; hint: string }) {
  return (
    <div className="metric" title={hint}>
      <div className="metric-name">{name}</div>
      <div className="metric-value">{value}</div>
      <div className="meter">
        <div style={{ width: `${Math.max(0, Math.min(1, score)) * 100}%` }} />
      </div>
    </div>
  );
}
