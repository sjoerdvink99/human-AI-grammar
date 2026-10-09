import type { ClusterNode, Doc, Exploration, ExploreEvent, Highlight, Paper } from "../../shared/types.ts";

async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  search: (q: string) => fetch(`/api/search?q=${encodeURIComponent(q)}`).then((r) => json<Paper[]>(r)),
  /** P6 tool_6 execute: r20 -> r1_2 */
  paper: (id: string) => fetch(`/api/paper/${encodeURIComponent(id)}`).then((r) => json<Doc>(r)),
  relabel: (x: Exploration) =>
    fetch("/api/relabel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(x) }).then((r) =>
      json<{ tree: ClusterNode }>(r),
    ),
  /** Process 2: streams progress events */
  async explore(doc: Doc, spans: Highlight[], onEvent: (e: ExploreEvent) => void) {
    const res = await fetch("/api/explore", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ docId: doc.id, docTitle: doc.title, docPaperId: doc.paperId, spans }),
    });
    if (!res.body) throw new Error("No response stream");
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line) onEvent(JSON.parse(line));
      }
    }
  },
};
