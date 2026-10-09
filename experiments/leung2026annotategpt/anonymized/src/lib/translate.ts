// Process 1: [tool translate]  r1 -> r2* + r3 + r4*
import type { DocModel, PageImage, SourceDoc, WordRecord } from '../types';

export const RENDER_SCALE = 2;

export async function translateDoc(src: SourceDoc): Promise<DocModel> {
  const { pages, words } = src.kind === 'pdf' ? await loadPdf(src.data) : layoutText(src.text);
  return { name: src.name, pages, words, fullText: buildFullText(words, pages.length), renderScale: RENDER_SCALE };
}

/** r3: plain text with page markers, reconstructed from the word records */
export function buildFullText(words: WordRecord[], pageCount: number): string {
  const parts: string[] = [];
  let page = 0;
  let line = -1;
  for (const w of words) {
    if (w.page !== page) {
      page = w.page;
      parts.push(`${parts.length ? '\n\n' : ''}[[page ${page}]]\n`);
      line = w.line;
    } else if (w.line !== line) {
      parts.push('\n');
      line = w.line;
    } else parts.push(' ');
    parts.push(w.text);
  }
  if (!words.length) for (let p = 1; p <= pageCount; p++) parts.push(`[[page ${p}]]\n`);
  return parts.join('');
}

async function loadPdf(data: ArrayBuffer): Promise<{ pages: PageImage[]; words: WordRecord[] }> {
  // pdf.js is loaded lazily (browser only)
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;
  const pages: PageImage[] = [];
  const words: WordRecord[] = [];
  let line = -1;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: RENDER_SCALE });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(vp.width);
    canvas.height = Math.floor(vp.height);
    await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp }).promise;
    pages.push({ page: p, width: vp1.width, height: vp1.height, canvas });

    const content = await page.getTextContent();
    let lastY = Number.NaN;
    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const [, , c, d, e, f] = item.transform as number[];
      const fontH = Math.hypot(c, d) || item.height || 10;
      const [bx, by] = vp1.convertToViewportPoint(e, f);
      if (Number.isNaN(lastY) || Math.abs(by - lastY) > fontH * 0.5) line++;
      lastY = by;
      const str = item.str;
      const perChar = (item.width || fontH * 0.5 * str.length) / Math.max(str.length, 1);
      const re = /\S+/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(str))) {
        words.push({
          i: words.length,
          text: m[0],
          page: p,
          x: bx + m.index * perChar,
          y: by - fontH * 0.85,
          w: m[0].length * perChar,
          h: fontH * 1.1,
          line,
        });
      }
    }
  }
  return { pages, words };
}

// ---------- plain text: lay out pages ourselves so we know every word box ----------
const PAGE_W = 816;
const PAGE_H = 1056;
const MARGIN_X = 96;
const MARGIN_Y = 88;
const BODY = { size: 17, lh: 27, font: 'Georgia, "Times New Roman", serif', weight: 'normal' };
const HEAD = { size: 23, lh: 34, font: 'Georgia, "Times New Roman", serif', weight: 'bold' };

export function layoutText(text: string): { pages: PageImage[]; words: WordRecord[] } {
  const measure = document.createElement('canvas').getContext('2d')!;
  const words: WordRecord[] = [];
  const pageDraws: { page: number; draws: { t: string; x: number; y: number; s: typeof BODY }[] }[] = [];
  let page = 1;
  let y = MARGIN_Y;
  let line = -1;
  let draws: { t: string; x: number; y: number; s: typeof BODY }[] = [];
  const newPage = () => {
    pageDraws.push({ page, draws });
    draws = [];
    page++;
    y = MARGIN_Y;
  };
  const paragraphs = text.replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  for (const para of paragraphs) {
    const isHead = para.startsWith('#');
    const s = isHead ? HEAD : BODY;
    const body = isHead ? para.replace(/^#+\s*/, '') : para.replace(/\s*\n\s*/g, ' ');
    measure.font = `${s.weight} ${s.size}px ${s.font}`;
    const space = measure.measureText(' ').width;
    const tokens = body.split(/\s+/).filter(Boolean);
    let x = MARGIN_X;
    const startLine = () => {
      if (y + s.lh > PAGE_H - MARGIN_Y) newPage();
      line++;
      x = MARGIN_X;
    };
    startLine();
    for (const tok of tokens) {
      const w = measure.measureText(tok).width;
      if (x > MARGIN_X && x + w > PAGE_W - MARGIN_X) {
        y += s.lh;
        startLine();
      }
      words.push({ i: words.length, text: tok, page, x, y: y + (s.lh - s.size * 1.25) / 2, w, h: s.size * 1.25, line });
      draws.push({ t: tok, x, y: y + s.lh / 2, s });
      x += w + space;
    }
    y += s.lh + (isHead ? 10 : 14);
  }
  pageDraws.push({ page, draws });

  const pages: PageImage[] = pageDraws.map(({ page: p, draws: ds }) => {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W * RENDER_SCALE;
    canvas.height = PAGE_H * RENDER_SCALE;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(RENDER_SCALE, RENDER_SCALE);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.fillStyle = '#1d1d1f';
    ctx.textBaseline = 'middle';
    for (const d of ds) {
      ctx.font = `${d.s.weight} ${d.s.size}px ${d.s.font}`;
      ctx.fillText(d.t, d.x, d.y);
    }
    ctx.fillStyle = '#999';
    ctx.font = `12px ${BODY.font}`;
    ctx.fillText(String(p), PAGE_W / 2 - 4, PAGE_H - 40);
    return { page: p, width: PAGE_W, height: PAGE_H, canvas };
  });
  return { pages, words };
}
