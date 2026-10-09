// [tool_3 compose]: deterministic SVG composition.
import type { Layout } from '../shared/types.ts';
import { escapeXml, placeSvg, wrapText } from './svg.ts';

const W = 600;
const H = 500;
const FONT = `font-family="Helvetica, Arial, sans-serif"`;

function textLines(lines: string[], x: number, y: number, size: number, lineHeight: number, attrs = ''): string {
  const font = /font-family=/.test(attrs) ? '' : FONT; // never emit a duplicate attribute
  return lines
    .map((l, i) => `<text x="${x}" y="${y + i * lineHeight}" font-size="${size}" ${font} ${attrs}>${escapeXml(l)}</text>`)
    .join('');
}

// P6/P7: r11|r14 + r16 → r17_1|r17_2 — illustration with title band
export function composeCard(illustration: string, title: string, subtitle: string, prefix: string): string {
  const titleLines = wrapText(title, 38, 1);
  const subLines = wrapText(subtitle, 70, 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="#ffffff"/>
${placeSvg(illustration, 0, 0, W, 380, prefix)}
<rect y="380" width="${W}" height="120" fill="#16161d"/>
${textLines(titleLines, 28, 422, 26, 30, 'fill="#ffffff" font-weight="700"')}
${textLines(subLines, 28, 455, 15, 20, 'fill="#c9c9d6"')}
</svg>`;
}

// P8: r19 + r20 → r17_3 — copy laid out with a template
export function composeCopyCard(text: string, layout: Layout): string {
  const bg: Record<Layout, string> = { bold: '#ff5a36', minimal: '#f6f4ef', quote: '#1f3a5f', banner: '#ffffff' };
  const fg: Record<Layout, string> = { bold: '#ffffff', minimal: '#1a1a1a', quote: '#f1f1f1', banner: '#1a1a1a' };
  let body = '';
  if (layout === 'bold') {
    const size = text.length < 60 ? 46 : text.length < 140 ? 32 : 20;
    const chars = Math.floor(1000 / size);
    const lines = wrapText(text, chars, Math.floor(400 / (size * 1.2)));
    body = textLines(lines, 40, 90, size, size * 1.2, `fill="${fg.bold}" font-weight="800"`);
  } else if (layout === 'minimal') {
    const lines = wrapText(text, 44, 14);
    const startY = H / 2 - (lines.length * 30) / 2 + 20;
    body = `<line x1="40" y1="60" x2="120" y2="60" stroke="#1a1a1a" stroke-width="3"/>` +
      textLines(lines, W / 2, startY, 22, 30, `fill="${fg.minimal}" text-anchor="middle"`);
  } else if (layout === 'quote') {
    const lines = wrapText(text, 40, 11);
    body = `<text x="40" y="140" font-size="160" font-family="Georgia, serif" fill="#f5b942">“</text>` +
      textLines(lines, 60, 170, 24, 32, `fill="${fg.quote}" font-family="Georgia, serif" font-style="italic"`);
  } else {
    const lines = wrapText(text, 46, 10);
    body = `<rect width="${W}" height="110" fill="#2bb673"/><rect y="${H - 24}" width="${W}" height="24" fill="#2bb673"/>` +
      textLines(lines.slice(0, 2), 32, 50, 24, 30, 'fill="#ffffff" font-weight="700"') +
      textLines(lines.slice(2), 32, 160, 20, 28, `fill="${fg.banner}"`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="${bg[layout]}"/>
${body}
</svg>`;
}

// P9: r21* → r22 — board grid of the selected visuals
export function composeBoard(visuals: string[], title: string): string {
  const cols = visuals.length <= 1 ? 1 : visuals.length <= 4 ? 2 : 3;
  const rows = Math.ceil(visuals.length / cols);
  const gap = 24;
  const header = 80;
  const cw = W / 2;
  const ch = H / 2;
  const bw = cols * cw + (cols + 1) * gap;
  const bh = header + rows * ch + (rows + 1) * gap;
  const tiles = visuals
    .map((v, i) => {
      const x = gap + (i % cols) * (cw + gap);
      const y = header + gap + Math.floor(i / cols) * (ch + gap);
      return `<rect x="${x - 1}" y="${y - 1}" width="${cw + 2}" height="${ch + 2}" fill="#d9d9e3"/>` + placeSvg(v, x, y, cw, ch, `b${i}_`);
    })
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bw} ${bh}" width="${bw}" height="${bh}">
<rect width="${bw}" height="${bh}" fill="#eeeef3"/>
${textLines(wrapText(title || 'Concept board', 60, 1), gap, 52, 28, 30, 'fill="#16161d" font-weight="700"')}
${tiles}
</svg>`;
}
