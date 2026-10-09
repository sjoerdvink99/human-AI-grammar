// tool_4 translate — r5 + r14 + r15 → r16: an annotated report visual (SVG).
// The chart is rendered from the current spec; each check row is clickable (data-check) for process 4.
import { CHECKS, type CheckId } from '../../shared/checks';
import type { Report, Scores, Verdicts, VegaLiteSpec } from '../../shared/types';
import { loadSpecRows } from '../datasets';
import { runSpec } from './execute';

const COLORS = { pass: '#2e7d32', warn: '#ed8f03', fail: '#c62828' } as const;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export async function renderReport(
  spec: VegaLiteSpec,
  combined: Scores,
  verdicts: Verdicts,
  specVersion: number,
): Promise<Report> {
  let chartSvg: string;
  let cw = 320;
  let ch = 220;
  try {
    const { view } = await runSpec(spec, await loadSpecRows(spec));
    chartSvg = await view.toSVG();
    const m = chartSvg.match(/width="([\d.]+)" height="([\d.]+)"/);
    if (m) { cw = +m[1]; ch = +m[2]; }
  } catch (e: any) {
    chartSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}"><rect width="100%" height="100%" fill="#fee"/><text x="10" y="24" font-size="12" fill="#c62828">Spec failed: ${esc(String(e?.message ?? e)).slice(0, 80)}</text></svg>`;
  }
  // Scale large charts down to keep the report compact.
  const scale = Math.min(1, 520 / cw, 420 / ch);
  const dw = Math.round(cw * scale);
  const dh = Math.round(ch * scale);
  const pad = 16;
  const panelX = pad * 2 + dw;
  const panelW = 330;
  const ids = Object.keys(combined.perCheck) as CheckId[];
  const rowH = 34;
  const height = Math.max(dh + pad * 2 + 24, 110 + ids.length * rowH);
  const width = panelX + panelW + pad;
  const gradeColor = { A: COLORS.pass, B: COLORS.pass, C: COLORS.warn, D: COLORS.fail, F: COLORS.fail }[verdicts.grade];

  const rowsSvg = ids
    .map((id, i) => {
      const s = combined.perCheck[id] ?? 0;
      const v = verdicts.perCheck[id] ?? 'warn';
      const y = 96 + i * rowH;
      return `<g class="check-row" data-check="${id}" style="cursor:pointer">
  <title>${esc(CHECKS[id].description)} — click to fix</title>
  <rect x="${panelX}" y="${y - 4}" width="${panelW}" height="${rowH - 4}" rx="6" fill="#fafafa" stroke="#e0e0e0"/>
  <rect x="${panelX + 8}" y="${y + 4}" width="44" height="16" rx="8" fill="${COLORS[v]}"/>
  <text x="${panelX + 30}" y="${y + 16}" font-size="10" fill="#fff" text-anchor="middle" font-weight="600">${v.toUpperCase()}</text>
  <text x="${panelX + 60}" y="${y + 16}" font-size="12" fill="#222">${esc(CHECKS[id].title)}</text>
  <rect x="${panelX + 210}" y="${y + 7}" width="90" height="10" rx="3" fill="#e0e0e0"/>
  <rect x="${panelX + 210}" y="${y + 7}" width="${Math.round(90 * s)}" height="10" rx="3" fill="${COLORS[v]}"/>
  <text x="${panelX + 306}" y="${y + 16}" font-size="10" fill="#555">${s.toFixed(2)}</text>
</g>`;
    })
    .join('\n');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="system-ui, sans-serif">
<rect width="100%" height="100%" fill="#fff"/>
<text x="${pad}" y="${pad + 8}" font-size="12" fill="#666">Spec version r5_${specVersion}</text>
<image x="${pad}" y="${pad + 20}" width="${dw}" height="${dh}" href="data:image/svg+xml;base64,${Buffer.from(chartSvg).toString('base64')}"/>
<circle cx="${panelX + 28}" cy="44" r="26" fill="${gradeColor}"/>
<text x="${panelX + 28}" y="54" font-size="28" font-weight="700" fill="#fff" text-anchor="middle">${verdicts.grade}</text>
<text x="${panelX + 66}" y="38" font-size="13" fill="#222" font-weight="600">Overall quality</text>
<text x="${panelX + 66}" y="58" font-size="12" fill="#555">${combined.overall.toFixed(2)} · ${ids.length} checks</text>
${rowsSvg}
</svg>`;
  return { svg, specVersion };
}
