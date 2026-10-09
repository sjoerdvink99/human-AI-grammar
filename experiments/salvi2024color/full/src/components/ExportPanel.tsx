import { useMemo, useState } from 'react';
import type { Curve, ExportRequest } from '../types';
import { serialise, toRgbControlPoints } from '../lib/export';

/** P6 [human specify] export_request → [tool translate] rgb_control_points. */
export function ExportPanel({ curve }: { curve: Curve }) {
  const [req, setReq] = useState<ExportRequest>({ format: 'csv', points: 'control', range: '0-255' });
  const [name, setName] = useState('my-colormap');
  const [copied, setCopied] = useState(false);
  const rows = useMemo(() => toRgbControlPoints(curve, req), [curve, req]);
  const file = useMemo(() => serialise(rows, req, name.trim() || 'colormap'), [rows, req, name]);

  const download = () => {
    const url = URL.createObjectURL(new Blob([file.text], { type: file.mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = file.filename;
    a.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(file.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div className="export">
      <div className="export-form">
        <label className="field"><span>Name</span><input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">
          <span>Format</span>
          <select value={req.format} onChange={(e) => setReq({ ...req, format: e.target.value as ExportRequest['format'] })}>
            <option value="csv">CSV (t,r,g,b)</option>
            <option value="json">JSON</option>
            <option value="paraview">ParaView XML</option>
          </select>
        </label>
        <label className="field">
          <span>Points</span>
          <select value={String(req.points)} onChange={(e) => setReq({ ...req, points: e.target.value === 'control' ? 'control' : Number(e.target.value) })}>
            <option value="control">control points ({curve.points.length})</option>
            <option value="16">16 resampled</option>
            <option value="32">32 resampled</option>
            <option value="64">64 resampled</option>
            <option value="256">256 resampled</option>
          </select>
        </label>
        <label className="field">
          <span>Value range</span>
          <select value={req.range} onChange={(e) => setReq({ ...req, range: e.target.value as ExportRequest['range'] })}>
            <option value="0-255">0–255</option>
            <option value="0-1">0–1</option>
          </select>
        </label>
        <div className="actions">
          <button className="primary" onClick={download}>Download {file.filename}</button>
          <button onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
      </div>
      <div className="rgb-table">
        <table>
          <thead><tr><th>t</th><th>R</th><th>G</th><th>B</th><th></th></tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const k = req.range === '0-255' ? 1 : 255;
              return (
                <tr key={i}>
                  <td>{r.t.toFixed(3)}</td><td>{r.r}</td><td>{r.g}</td><td>{r.b}</td>
                  <td><span className="chip" style={{ background: `rgb(${r.r * k},${r.g * k},${r.b * k})` }} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
