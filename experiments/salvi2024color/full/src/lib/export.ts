// P6 [tool translate]: selected_curve + export_request → rgb_control_points (and file text).
import type { Curve, ExportRequest, RgbPoint } from '../types';
import { clipToGamut, labToRgb, clamp01 } from './color';
import { curveLabs, evenT, sampleLabs } from './colormap';

export function toRgbControlPoints(curve: Curve, req: ExportRequest): RgbPoint[] {
  const labs = curveLabs(curve);
  const ts = req.points === 'control' ? curve.points.map((p) => p.t) : evenT(Math.max(2, req.points));
  const scale = req.range === '0-255' ? 255 : 1;
  const round = (v: number) => (scale === 255 ? Math.round(v * 255) : Math.round(v * 10000) / 10000);
  return ts.map((t) => {
    const [r, g, b] = labToRgb(clipToGamut(sampleLabs(labs, t))).map(clamp01);
    return { t: Math.round(t * 10000) / 10000, r: round(r), g: round(g), b: round(b) };
  });
}

export function serialise(rows: RgbPoint[], req: ExportRequest, name = 'SystemX'): { text: string; filename: string; mime: string } {
  if (req.format === 'json') {
    return {
      text: JSON.stringify({ name, range: req.range, points: rows }, null, 2),
      filename: `${name}.json`,
      mime: 'application/json',
    };
  }
  if (req.format === 'paraview') {
    // ParaView colour-map XML expects 0..1 values
    const div = req.range === '0-255' ? 255 : 1;
    const pts = rows
      .map((p) => `    <Point x="${p.t}" o="1" r="${(p.r / div).toFixed(4)}" g="${(p.g / div).toFixed(4)}" b="${(p.b / div).toFixed(4)}"/>`)
      .join('\n');
    return {
      text: `<ColorMaps>\n  <ColorMap name="${name}" space="Lab">\n${pts}\n  </ColorMap>\n</ColorMaps>\n`,
      filename: `${name}.xml`,
      mime: 'application/xml',
    };
  }
  return {
    text: ['t,r,g,b', ...rows.map((p) => `${p.t},${p.r},${p.g},${p.b}`)].join('\n') + '\n',
    filename: `${name}.csv`,
    mime: 'text/csv',
  };
}
