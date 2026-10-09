// Text measurement and wrapping, shared by the layout optimizer (tool_2) and the SVG renderer (tool_3).

export type Measure = (text: string, fontSize: number, fontFamily: string, fontWeight?: number) => number;

/** Approximate width; used in tests and before fonts are available. */
export const approxMeasure: Measure = (text, size, _family, weight = 400) => text.length * size * (weight >= 600 ? 0.58 : 0.52);

let ctx: CanvasRenderingContext2D | null = null;
export const measure: Measure = (text, size, family, weight = 400) => {
  if (typeof document === 'undefined') return approxMeasure(text, size, family, weight);
  ctx ??= document.createElement('canvas').getContext('2d');
  if (!ctx) return approxMeasure(text, size, family, weight);
  ctx.font = `${weight} ${size}px "${family}", sans-serif`;
  return ctx.measureText(text).width;
};

export interface Segment {
  text: string;
  hl: boolean;
}
export type Line = Segment[];

/** Split text into segments marking highlighted phrases. */
export function segment(text: string, highlights: string[] = []): Segment[] {
  const marks: [number, number][] = [];
  for (const h of highlights) {
    if (!h) continue;
    const i = text.indexOf(h);
    if (i >= 0 && !marks.some(([a, b]) => i < b && i + h.length > a)) marks.push([i, i + h.length]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  const out: Segment[] = [];
  let pos = 0;
  for (const [a, b] of marks) {
    if (a > pos) out.push({ text: text.slice(pos, a), hl: false });
    out.push({ text: text.slice(a, b), hl: true });
    pos = b;
  }
  if (pos < text.length) out.push({ text: text.slice(pos), hl: false });
  return out;
}

/** Greedy word wrap that keeps highlight segments intact where possible. */
export function wrap(
  text: string,
  highlights: string[] | undefined,
  width: number,
  fontSize: number,
  fontFamily: string,
  fontWeight = 400,
  m: Measure = measure,
): Line[] {
  const lines: Line[] = [];
  for (const para of text.split('\n')) {
    // tokens: words with their highlight flag
    const tokens: Segment[] = [];
    for (const seg of segment(para, highlights)) {
      const parts = seg.text.split(/(\s+)/).filter((p) => p.length > 0);
      for (const p of parts) tokens.push({ text: p, hl: seg.hl });
    }
    let line: Segment[] = [];
    let lineW = 0;
    for (const t of tokens) {
      const w = m(t.text, fontSize, fontFamily, t.hl ? 700 : fontWeight);
      if (/^\s+$/.test(t.text)) {
        if (line.length) {
          line.push(t);
          lineW += w;
        }
        continue;
      }
      if (lineW + w > width && line.length) {
        while (line.length && /^\s+$/.test(line[line.length - 1].text)) line.pop();
        lines.push(merge(line));
        line = [];
        lineW = 0;
      }
      line.push(t);
      lineW += w;
    }
    while (line.length && /^\s+$/.test(line[line.length - 1].text)) line.pop();
    lines.push(merge(line));
  }
  return lines;
}

function merge(line: Segment[]): Line {
  const out: Segment[] = [];
  for (const s of line) {
    const last = out[out.length - 1];
    if (last && last.hl === s.hl) last.text += s.text;
    else out.push({ ...s });
  }
  return out;
}

export const lineHeight = (fontSize: number) => Math.round(fontSize * 1.35);

export function textHeight(text: string, width: number, fontSize: number, fontFamily: string, fontWeight = 400, m: Measure = measure) {
  return wrap(text, [], width, fontSize, fontFamily, fontWeight, m).length * lineHeight(fontSize);
}

/** Loads the given web fonts (regular and bold) so canvas text measurement matches what the SVG renders. */
export async function ensureFonts(families: string[]): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const loads = [...new Set(families)].flatMap((f) => [400, 700, 800].map((w) => document.fonts.load(`${w} 16px "${f}"`).catch(() => [])));
  await Promise.all(loads);
}
