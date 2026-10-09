import type { Board, BoardDoc, ClusterLabel, ConceptMap, Document, Evidence, ExplorationTrace, Highlight } from '../shared/types';

async function json<T>(r: Response): Promise<T> {
  if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? r.statusText);
  return r.json() as Promise<T>;
}

export const api = {
  listDocuments: () => fetch('/api/documents').then((r) => json<Array<{ id: string; title: string }>>(r)),
  /** process 6: [tool_6 execute] r20 → r1_2 */
  openDocument: (id: string) => fetch(`/api/documents/${id}`).then((r) => json<Document>(r)),
  addDocument: (title: string, text: string) =>
    fetch('/api/documents', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, text }) }).then((r) => json<Document>(r)),
  /** process 3: [tool_6 select] r15 → r16 */
  evidence: (label: string) => fetch(`/api/evidence?label=${encodeURIComponent(label)}`).then((r) => json<Evidence[]>(r)),
  /** processes 4/5: [tool_6 extract] r17 → r19 */
  boardDocs: (board: Board) =>
    fetch('/api/board-docs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ board }) }).then((r) => json<BoardDoc[]>(r)),
  /** [model_3 generate]~ again on an existing r13_1 */
  regenerateLabels: (graph: ConceptMap) =>
    fetch('/api/labels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ graph }) })
      .then((r) => json<{ r14_labels: ClusterLabel[]; r13_2_conceptMap: ConceptMap }>(r)),
  /** process 2, streamed: calls onStage for every representation produced. */
  async explore(focus: Highlight[], onStage: (stage: string, data: unknown) => void): Promise<ExplorationTrace> {
    const r = await fetch('/api/explore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ focus }) });
    if (!r.ok || !r.body) throw new Error(((await r.json().catch(() => ({}))) as { error?: string }).error ?? r.statusText);
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        if (!line.trim()) continue;
        const msg = JSON.parse(line) as { stage: string; data: unknown };
        if (msg.stage === 'error') throw new Error(String(msg.data));
        if (msg.stage === 'done') return msg.data as ExplorationTrace;
        onStage(msg.stage, msg.data);
      }
    }
    throw new Error('exploration ended without a result');
  },
};
