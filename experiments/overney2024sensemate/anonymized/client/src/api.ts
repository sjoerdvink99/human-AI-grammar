import type {
  AppliedCode,
  Codebook,
  CodeId,
  Doc,
  Excerpt,
  PassageVerdict,
  RelatedPassage,
  SalienceResult,
  Segment,
  Span,
  Suggestion,
  Verdict,
} from '../../shared/types.ts';

export interface DocState {
  document: Doc;
  documentCodes: CodeId[];
  salience: SalienceResult | null;
  suggestions: Suggestion[];
  verdicts: Record<string, Verdict>;
  appliedCodes: Record<string, AppliedCode>;
  excerpts: Excerpt[];
  segments: Segment[];
}

async function j<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? r.statusText);
  return body as T;
}

export const api = {
  state: () => j<{ documents: Doc[]; codebook: Codebook }>('/api/state'),
  doc: (id: string) => j<DocState>(`/api/documents/${id}`),
  setDocumentCodes: (id: string, codes: CodeId[]) =>
    j<{ documentCodes: CodeId[] }>(`/api/documents/${id}/codes`, { method: 'PUT', body: JSON.stringify({ codes }) }),
  codeEntry: (codeId: CodeId) => j<{ codeDefinition: string; codeExample: string }>(`/api/codebook/${codeId}`),
  verdict: (id: string, verdict: Verdict) =>
    j<{ verdict: Verdict; appliedCode: AppliedCode }>(`/api/suggestions/${id}/verdict`, { method: 'POST', body: JSON.stringify({ verdict }) }),
  phraseMap: (docId: string, span: Span) => j<{ svg: string }>('/api/phrase-map', { method: 'POST', body: JSON.stringify({ docId, span }) }),
  saveExcerpt: (docId: string, span: Span) => j<Excerpt>('/api/excerpts', { method: 'POST', body: JSON.stringify({ docId, span }) }),
  deleteExcerpt: (id: string) => j(`/api/excerpts/${id}`, { method: 'DELETE' }),
  related: (id: string) => j<{ passages: RelatedPassage[] }>(`/api/suggestions/${id}/related`),
  relatedVerdict: (id: string, p: Span, verdict: PassageVerdict) =>
    j(`/api/suggestions/${id}/related-verdict`, { method: 'POST', body: JSON.stringify({ start: p.start, end: p.end, verdict }) }),
  saveSegment: (docId: string, codeId: CodeId, span: Span) =>
    j<Segment>('/api/segments', { method: 'POST', body: JSON.stringify({ docId, codeId, span }) }),
  deleteSegment: (id: string) => j(`/api/segments/${id}`, { method: 'DELETE' }),

  /** Process 3, streamed: calls onStage for each pipeline stage. */
  async suggest(id: string, onStage: (msg: any) => void) {
    const r = await fetch(`/api/documents/${id}/suggest`, { method: 'POST' });
    if (!r.body) throw new Error('No response body');
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) onStage(JSON.parse(line));
      }
    }
  },
};
