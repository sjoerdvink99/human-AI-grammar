// Process 1, [tool translate]: document -> page_images* + document_text + word_positions*
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PageImage, PreparedDocument, WordPosition } from '../types';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const RENDER_SCALE = 2; // bitmap resolution; display size is set by CSS

interface TextItemLike {
  str: string;
  transform: number[];
  width: number;
  hasEOL?: boolean;
}

export async function preparePdf(data: ArrayBuffer, name: string): Promise<PreparedDocument> {
  const pdf = await pdfjs.getDocument({ data }).promise;
  const pageImages: PageImage[] = [];
  const wordPositions: WordPosition[] = [];
  let documentText = '';
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = '100px serif';

  for (let p = 0; p < pdf.numPages; p++) {
    const page = await pdf.getPage(p + 1);
    const viewport = page.getViewport({ scale: RENDER_SCALE });

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    pageImages.push({ page: p, dataUrl: canvas.toDataURL('image/png'), width: canvas.width, height: canvas.height });

    const content = await page.getTextContent();
    let lastBaseline: number | null = null;
    let lastLineHeight = 0;

    for (const raw of content.items) {
      const item = raw as TextItemLike;
      if (!('str' in item) || !item.str.trim()) continue;
      const tx = pdfjs.Util.transform(viewport.transform, item.transform);
      const fontH = Math.hypot(tx[2], tx[3]);
      const baseline = tx[5];
      const left = tx[4];
      const width = item.width * viewport.scale;

      // Separators in document_text: paragraph break on a large vertical gap, space otherwise.
      if (documentText) {
        if (lastBaseline !== null && baseline - lastBaseline > lastLineHeight * 2.4) documentText += '\n\n';
        else if (!documentText.endsWith(' ')) documentText += ' ';
      }
      if (p > 0 && lastBaseline === null && documentText && !documentText.endsWith('\n')) documentText += ' ';
      lastBaseline = baseline;
      lastLineHeight = fontH;

      // Split the item into words, placing each by its measured share of the item width.
      const str = item.str;
      const totalW = measure.measureText(str).width || 1;
      const re = /\S+/g;
      let m: RegExpExecArray | null;
      const itemStart = documentText.length;
      while ((m = re.exec(str))) {
        const before = measure.measureText(str.slice(0, m.index)).width / totalW;
        const wFrac = measure.measureText(m[0]).width / totalW;
        wordPositions.push({
          index: wordPositions.length,
          page: p,
          text: m[0],
          x: (left + before * width) / viewport.width,
          y: (baseline - fontH * 0.85) / viewport.height,
          w: (wFrac * width) / viewport.width,
          h: (fontH * 1.1) / viewport.height,
          charStart: itemStart + m.index,
          charEnd: itemStart + m.index + m[0].length,
        });
      }
      documentText += str;
    }
  }

  return { name, pageImages, documentText, wordPositions };
}
