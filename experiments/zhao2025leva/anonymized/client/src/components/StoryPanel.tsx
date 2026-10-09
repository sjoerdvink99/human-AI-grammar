// Process 5: (r8) -> [tool_1 translate] -> + (r22) -> [human select] -> + (r23) -> [tool_1 extract] -> (r24) + (r25)*
//            -> [model generate]~ -> (r26) -> [model translate]~ -> (r27) -> [tool_1 execute] -> (r28)
import { useMemo, useState } from "react";
import type { DashboardSpec, DataProfile, ExtractedViews, Row } from "../../../shared/types";
import { extractViews } from "../../../shared/tools";
import { toVegaLite } from "../../../shared/vegalite";
import { renderToPng } from "../tools/render";
import { post } from "../api";
import { ErrorBox, Loading } from "./Status";

const MARK_GLYPH: Record<string, string> = { bar: "▮▮▯", line: "╱╲╱", point: "∴", area: "◢◣", tick: "┃┃", arc: "◔" };

/** tool_1 execute: substitutes r25 images into the r27 HTML to produce the r28 document. */
export function executeStoryHtml(r27: string, r25: Record<string, string>): string {
  const body = r27.replace(/\{\{chart:([\w-]+)\}\}/g, (_m, id) =>
    r25[id] ? `<img src="${r25[id]}" alt="chart ${id}" style="max-width:100%;height:auto">` : "");
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:Georgia,serif;max-width:760px;margin:24px auto;padding:0 16px;line-height:1.55;color:#222}img{display:block;margin:8px auto}</style></head><body>${body}</body></html>`;
}

export function StoryPanel({ r1, r6, r8 }: { r1: DataProfile; r6: Row[]; r8: DashboardSpec }) {
  const [r23, setR23] = useState<string[]>([]);
  const [r24, setR24] = useState<ExtractedViews | null>(null);
  const [r25, setR25] = useState<Record<string, string> | null>(null);
  const [r26, setR26] = useState<string | null>(null);
  const [r27, setR27] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: string) => setR23((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const run = async () => {
    setError(null); setR24(null); setR25(null); setR26(null); setR27(null);
    try {
      // tool_1 extract
      setStatus("Extracting views and snapshots (r24, r25)…");
      const ex = extractViews(r8, r23, r6, r1);
      const images: Record<string, string> = {};
      for (const v of ex.views) images[v.id] = await renderToPng(toVegaLite(v.spec, r1, { kind: "standalone" }), r6);
      setR24(ex); setR25(images);
      // model generate
      setStatus("Model is writing the narrative (r26)…");
      const narrative = (await post<{ r26: string }>("/api/p5/narrative", { r24: ex })).r26;
      setR26(narrative);
      // model translate
      setStatus("Model is translating the narrative to HTML (r27)…");
      const html = (await post<{ r27: string }>("/api/p5/html", { r26: narrative, charts: ex.views.map((v) => ({ id: v.id, title: v.spec.title })) })).r27;
      setR27(html);
      setStatus(null);
    } catch (e) {
      setError((e as Error).message);
      setStatus(null);
    }
  };

  // tool_1 execute -> r28
  const r28 = useMemo(() => (r27 && r25 ? executeStoryHtml(r27, r25) : null), [r27, r25]);

  return (
    <div className="panel-body">
      <p className="muted">Pick views on the dashboard map, then turn them into a data story.</p>
      {/* r22: the r8 spec translated into a layout map */}
      <div className="layout-map" aria-label="Dashboard layout map (r22)">
        {r8.views.map((v) => (
          <button key={v.id} className={`map-cell ${r23.includes(v.id) ? "active" : ""}`} onClick={() => toggle(v.id)} aria-pressed={r23.includes(v.id)}>
            <span className="glyph">{MARK_GLYPH[v.spec.mark]}</span>
            <span className="view-id">{v.id}</span>
            <span className="small">{v.spec.title}</span>
          </button>
        ))}
      </div>
      <div className="row">
        <button className="primary" disabled={!r23.length || !!status} onClick={run}>{r28 ? "Regenerate story" : "Create story"} ({r23.length} views)</button>
        {r23.length > 0 && <button className="link" onClick={() => setR23([])}>clear</button>}
      </div>
      {status && <Loading text={status} />}
      {error && <ErrorBox text={error} onRetry={run} />}
      {r25 && r24 && (
        <div className="thumbs">
          {r24.views.map((v) => <img key={v.id} src={r25[v.id]} alt={v.spec.title} title={`${v.id}: ${v.spec.title}`} />)}
        </div>
      )}
      {r26 && (
        <details>
          <summary className="small">Narrative (r26)</summary>
          <pre className="narrative">{r26}</pre>
        </details>
      )}
      {r27 && (
        <details>
          <summary className="small">Generated HTML (r27)</summary>
          <pre className="code">{r27}</pre>
        </details>
      )}
      {r28 && (
        <>
          <iframe className="story" sandbox="" srcDoc={r28} title="Data story (r28)" />
          <a className="link" download="story.html" href={URL.createObjectURL(new Blob([r28], { type: "text/html" }))}>Download HTML</a>
        </>
      )}
    </div>
  );
}
