// Process 6: tool translate — export_request + selected_curve -> rgb_control_points (+ file text).
import { labToRgb } from '../color/convert';
import { sampleCurve } from '../color/curve';
import type { Curve, ExportRequest, RgbControlPoint } from '../types';

export function exportControlPoints(curve: Curve, req: ExportRequest): RgbControlPoint[] {
  const n = Math.max(2, Math.min(1024, Math.round(req.count)));
  const scale = req.range === '0-255' ? 255 : 1;
  const round = (v: number) => (scale === 255 ? Math.round(v * 255) : Math.round(v * 1e4) / 1e4);
  return sampleCurve(curve, n).map((lab, i) => {
    const [r, g, b] = labToRgb(lab);
    return { t: Math.round((i / (n - 1)) * 1e4) / 1e4, r: round(r), g: round(g), b: round(b) };
  });
}

export function formatExport(points: RgbControlPoint[], req: ExportRequest): { text: string; filename: string; mime: string } {
  const name = req.name.trim().replace(/[^\w-]+/g, '_') || 'colormap';
  switch (req.format) {
    case 'csv':
      return {
        filename: `${name}.csv`,
        mime: 'text/csv',
        text: ['t,r,g,b', ...points.map((p) => `${p.t},${p.r},${p.g},${p.b}`)].join('\n') + '\n',
      };
    case 'json':
      return {
        filename: `${name}.json`,
        mime: 'application/json',
        text: JSON.stringify({ name, range: req.range, controlPoints: points }, null, 2),
      };
    case 'paraview': {
      const s = req.range === '0-255' ? 255 : 1;
      const pts = points
        .map((p) => `    <Point x="${p.t}" o="1" r="${p.r / s}" g="${p.g / s}" b="${p.b / s}"/>`)
        .join('\n');
      return {
        filename: `${name}.xml`,
        mime: 'application/xml',
        text: `<ColorMaps>\n  <ColorMap name="${name}" space="Lab">\n${pts}\n  </ColorMap>\n</ColorMaps>\n`,
      };
    }
    case 'matplotlib': {
      const s = req.range === '0-255' ? 255 : 1;
      const rows = points.map((p) => `    (${(p.r / s).toFixed(4)}, ${(p.g / s).toFixed(4)}, ${(p.b / s).toFixed(4)}),`).join('\n');
      return {
        filename: `${name}.py`,
        mime: 'text/x-python',
        text: `from matplotlib.colors import LinearSegmentedColormap\n\ncolors = [\n${rows}\n]\n${name} = LinearSegmentedColormap.from_list("${name}", colors)\n`,
      };
    }
  }
}
