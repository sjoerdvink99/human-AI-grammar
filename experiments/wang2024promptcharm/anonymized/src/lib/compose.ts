// tool_1 compose / tool_1 expand (history) and the process 9 comparison board.
import type { HistoryRecord } from '../types';
import { svgDataUrl } from './attention';

let counter = 0;
const newId = () => `v${Date.now().toString(36)}${(counter++).toString(36)}`;

/** tool_1 compose (process 1): r2..r7 -> an r8 record. */
export function composeRecord(fields: Omit<HistoryRecord, 'id' | 'version' | 'createdAt'>, history: HistoryRecord[]): HistoryRecord {
  return {
    ...fields,
    id: newId(),
    version: history.reduce((m, r) => Math.max(m, r.version), 0) + 1,
    createdAt: Date.now(),
  };
}

/** tool_1 expand (processes 5, 7, 8): fold a new round into r8*, keeping every earlier version. */
export function expandHistory(history: HistoryRecord[], record: HistoryRecord): HistoryRecord[] {
  return [...history, record];
}

/** r42 facets: which parts of each chosen version go onto the board. */
export type Facet = 'image' | 'prompt' | 'attention';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) {
      lines.push(line);
      line = w;
    } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * tool_1 extract (process 9): r8* + r42* -> r43* images, r44* prompts, r45* heat-map strips;
 * tool_1 compose: -> r46, one board with a column per chosen version.
 */
export async function composeBoard(records: HistoryRecord[], facets: Facet[]): Promise<string> {
  const images = records.map((r) => r.svg); // r43*
  const prompts = records.map((r) => r.prompt); // r44*
  const strips = records.map((r) => r.heatmaps); // r45*

  const col = 320;
  const pad = 16;
  const imgH = facets.includes('image') ? col : 0;
  const promptLines = facets.includes('prompt') ? prompts.map((p) => wrapText(p, 44)) : [];
  const textH = facets.includes('prompt') ? Math.max(...promptLines.map((l) => l.length)) * 16 + 8 : 0;
  const maxKeys = Math.max(...records.map((r) => r.keywords.length));
  const thumb = 56;
  const perRow = Math.floor(col / (thumb + 4));
  const attH = facets.includes('attention') ? Math.ceil(maxKeys / perRow) * (thumb + 18) : 0;
  const width = pad + records.length * (col + pad);
  const height = pad + 22 + imgH + (imgH ? pad : 0) + textH + attH + pad;

  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const x = pad + i * (col + pad);
    let y = pad;
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillText(`v${r.version} · ${r.origin} · seed ${r.seed}`, x, y + 14);
    y += 22;
    if (facets.includes('image')) {
      ctx.drawImage(await loadImage(svgDataUrl(images[i])), x, y, col, col);
      y += col + pad;
    }
    if (facets.includes('prompt')) {
      ctx.fillStyle = '#374151';
      ctx.font = '12px system-ui, sans-serif';
      promptLines[i].forEach((line, j) => ctx.fillText(line, x, y + 12 + j * 16));
      y += textH;
    }
    if (facets.includes('attention')) {
      ctx.font = '10px system-ui, sans-serif';
      for (let k = 0; k < strips[i].length; k++) {
        const tx = x + (k % perRow) * (thumb + 4);
        const ty = y + Math.floor(k / perRow) * (thumb + 18);
        ctx.drawImage(await loadImage(strips[i][k]), tx, ty, thumb, thumb);
        ctx.fillStyle = '#374151';
        ctx.fillText(r.keywords[k].text.slice(0, 10), tx, ty + thumb + 12);
      }
    }
  }
  return c.toDataURL('image/png');
}
