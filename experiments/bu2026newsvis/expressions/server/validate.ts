import { ATTRIBUTE_LABELS, type Script, type SaliencyGrid } from '../shared/types.ts';

/** Validates the model-composed script record and assigns stable section ids. */
export function validateScript(raw: Script): Script {
  if (!raw || !Array.isArray(raw.sections) || !raw.sections.length) throw new Error('Script has no sections');
  return {
    title: String(raw.title || 'Untitled data video').trim(),
    sections: raw.sections.map((s, i) => ({
      id: `s${i + 1}`,
      heading: String(s.heading ?? `Section ${i + 1}`).trim(),
      narration: String(s.narration ?? '').trim(),
      attribute: (ATTRIBUTE_LABELS as readonly string[]).includes(s.attribute) ? s.attribute : 'background',
      data_entities: Array.isArray(s.data_entities) ? s.data_entities.map(String) : [],
      visual_cue: String(s.visual_cue ?? '').trim(),
    })),
  };
}

/** Strips anything executable or external from a generated SVG and enforces the root element. */
export function sanitizeSvg(svg: string, w: number, h: number): string {
  let s = String(svg).trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('Generated illustration is not an SVG');
  s = s.slice(start, end + 6);
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')(?!#)[^"']*\2/gi, '$1$2#$2');
  if (!/viewBox=/.test(s.slice(0, s.indexOf('>')))) s = s.replace('<svg', `<svg viewBox="0 0 ${w} ${h}"`);
  if (!/xmlns=/.test(s.slice(0, s.indexOf('>')))) s = s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}

export function validateGrid(grid: number[][], rows: number, cols: number): SaliencyGrid {
  const out: SaliencyGrid = [];
  for (let r = 0; r < rows; r++) {
    const row: number[] = [];
    for (let c = 0; c < cols; c++) {
      const v = Number(grid?.[r]?.[c]);
      row.push(Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
    }
    out.push(row);
  }
  const max = Math.max(...out.flat());
  return max > 0 ? out.map((r) => r.map((v) => Math.round((v / max) * 100) / 100)) : out;
}
