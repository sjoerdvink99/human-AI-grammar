// P1 tool translate: document_1 -> page_images_1* + document_text_1 + word_positions_1*
import * as pdfjs from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PageImage, TranslatedDocument, Word } from '../types';

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

export const PAGE_WIDTH = 900;

/** Join words into document_text, breaking lines where there is a vertical gap (paragraphs). */
export function joinWords(words: Word[]): string {
  let out = '';
  words.forEach((w, k) => {
    if (k > 0) {
      const prev = words[k - 1];
      const newPara = prev.page !== w.page ? false : w.line !== prev.line && w.y - prev.y > prev.h * 1.9;
      out += newPara ? '\n\n' : ' ';
    }
    out += w.text;
  });
  return out;
}

export async function translatePdf(file: File): Promise<TranslatedDocument> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;
  const pageImages: PageImage[] = [];
  const words: Word[] = [];
  let line = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: PAGE_WIDTH / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d')!;
    await page.render({ canvasContext: ctx, viewport, canvas } as Parameters<typeof page.render>[0]).promise;
    pageImages.push({ page: p - 1, src: canvas.toDataURL('image/jpeg', 0.9), width: canvas.width, height: canvas.height });

    const content = await page.getTextContent();
    let lastY: number | null = null;
    let prevEndsWithSpace = true;
    for (const item of content.items) {
      if (!('str' in item)) continue;
      if (!item.str.trim()) {
        if (item.str.length) prevEndsWithSpace = true;
        continue;
      }
      const [, , , d, e, f] = item.transform as number[];
      const fontH = Math.abs(d) || item.height || 10;
      const [x0, yBase] = viewport.convertToViewportPoint(e, f);
      const [x1] = viewport.convertToViewportPoint(e + item.width, f);
      const scale = viewport.scale;
      const h = fontH * scale;
      if (lastY === null || Math.abs(yBase - lastY) > h * 0.5) line++;
      lastY = yBase;
      const str = item.str;
      const totalW = x1 - x0;
      const re = /\S+/g;
      let m: RegExpExecArray | null;
      const prev = words[words.length - 1];
      // ligatures and kerning split words into several items: glue a fragment that touches the previous word
      const glue = prev && prev.line === line && prev.page === p - 1 && !/^\s/.test(str) && !prevEndsWithSpace && Math.abs(x0 - (prev.x + prev.w)) < h * 0.15;
      while ((m = re.exec(str))) {
        const wx = x0 + (m.index / str.length) * totalW;
        const ww = (m[0].length / str.length) * totalW;
        if (glue && m.index === 0) {
          prev.text += m[0];
          prev.w = wx + ww - prev.x;
          continue;
        }
        words.push({ i: words.length, text: m[0], page: p - 1, x: wx, y: yBase - h * 0.85, w: ww, h: h * 1.1, line });
      }
      prevEndsWithSpace = /\s$/.test(str) || ('hasEOL' in item && !!item.hasEOL);
    }
  }
  return { title: file.name, pageImages, documentText: joinWords(words), wordPositions: words };
}

/** Lay out plain text onto letter-sized pages, recording exact word positions. */
export function translateText(text: string, title = 'Untitled'): TranslatedDocument {
  const W = PAGE_WIDTH;
  const H = Math.round(W * 11 / 8.5);
  const marginL = 90;
  const marginR = 150; // wide right margin for margin notes
  const marginT = 90;
  const marginB = 90;
  const font = 17;
  const lineH = 29;
  const pageImages: PageImage[] = [];
  const words: Word[] = [];
  const measure = document.createElement('canvas').getContext('2d')!;

  const paragraphs = text.replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim().replace(/\s+/g, ' ')).filter(Boolean);
  type Placed = { text: string; x: number; y: number; w: number; bold: boolean; size: number; page: number; line: number };
  const placed: Placed[] = [];
  let page = 0;
  let y = marginT;
  let line = 0;
  paragraphs.forEach((para, pi) => {
    const isHeading = pi === 0 || (para.length < 70 && !/[.!?]$/.test(para));
    const size = pi === 0 ? 26 : isHeading ? 20 : font;
    const lh = pi === 0 ? 40 : isHeading ? 32 : lineH;
    measure.font = `${isHeading ? 'bold ' : ''}${size}px Georgia, serif`;
    const space = measure.measureText(' ').width;
    let x = marginL;
    if (y + lh > H - marginB) { page++; y = marginT; }
    line++;
    for (const t of para.split(' ')) {
      const w = measure.measureText(t).width;
      if (x + w > W - marginR) {
        x = marginL;
        y += lh;
        line++;
        if (y + lh > H - marginB) { page++; y = marginT; }
      }
      placed.push({ text: t, x, y, w, bold: isHeading, size, page, line });
      x += w + space;
    }
    y += lh + (isHeading ? 6 : 14);
  });

  for (let p = 0; p <= page; p++) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#1d1d1f';
    ctx.textBaseline = 'alphabetic';
    for (const w of placed.filter((q) => q.page === p)) {
      ctx.font = `${w.bold ? 'bold ' : ''}${w.size}px Georgia, serif`;
      ctx.fillText(w.text, w.x, w.y + w.size);
    }
    ctx.fillStyle = '#999';
    ctx.font = '12px Georgia, serif';
    ctx.fillText(String(p + 1), W / 2 - 4, H - 40);
    pageImages.push({ page: p, src: canvas.toDataURL('image/png'), width: W, height: H });
  }
  for (const w of placed) {
    words.push({ i: words.length, text: w.text, page: w.page, x: w.x, y: w.y + w.size * 0.1, w: w.w, h: w.size * 1.15, line: w.line });
  }
  return { title, pageImages, documentText: joinWords(words), wordPositions: words };
}
