/** tool_3 match: ranked_papers -> source_documents (open-access full texts). */
import type { Work } from '../types.js';
import { downloadPdf, findArxivPdf } from '../scholar.js';

export interface SourceDocument {
  work: Work;
  pdfFile: string;
}

export async function retrieveDocuments(
  ranked: { work: Work; score: number }[],
  { want = 10, maxTries = 30 } = {},
  log: (m: string) => void,
): Promise<SourceDocument[]> {
  const docs: SourceDocument[] = [];
  const candidates = ranked.slice(0, maxTries);
  let i = 0;
  async function worker() {
    while (docs.length < want && i < candidates.length) {
      const { work } = candidates[i++];
      let file: string | null = null;
      for (const url of work.pdfUrls || []) {
        file = await downloadPdf(url);
        if (file) break;
      }
      if (!file) {
        const arxiv = await findArxivPdf(work.title).catch(() => null);
        if (arxiv) file = await downloadPdf(arxiv);
      }
      if (file && docs.length < want) {
        docs.push({ work, pdfFile: file });
        log(`retrieved "${work.title.slice(0, 70)}"`);
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return docs;
}
