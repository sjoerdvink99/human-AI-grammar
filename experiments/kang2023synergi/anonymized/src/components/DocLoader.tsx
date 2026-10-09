// Starting points for r1_1: search a paper to read, or paste any text.
import { useState } from "react";
import type { Doc, Paper } from "../../shared/types.ts";
import { api } from "../lib/api.ts";

export function DocLoader({ onOpen, onClose }: { onOpen: (d: Doc) => void; onClose?: () => void }) {
  const [tab, setTab] = useState<"search" | "paste">("search");
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Paper[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");

  async function search() {
    if (!q.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      setResults(await api.search(q));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function open(p: Paper) {
    setBusy(true);
    setErr(null);
    try {
      onOpen(await api.paper(p.paperId));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="loader">
      <div className="loader-head">
        <div className="tabs">
          <button className={tab === "search" ? "on" : ""} onClick={() => setTab("search")}>Open a paper</button>
          <button className={tab === "paste" ? "on" : ""} onClick={() => setTab("paste")}>Paste text</button>
        </div>
        {onClose && <button className="link" onClick={onClose}>Cancel</button>}
      </div>
      {tab === "search" ? (
        <>
          <div className="row">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} placeholder="Search Semantic Scholar by title or topic" />
            <button onClick={search} disabled={busy}>Search</button>
          </div>
          {results && (
            <ul className="results">
              {results.length === 0 && <li className="muted">No results.</li>}
              {results.map((p) => (
                <li key={p.paperId}>
                  <button className="link" onClick={() => open(p)} disabled={busy}>{p.title}</button>
                  <span className="muted"> {p.year ?? ""} · {p.citationCount ?? 0} citations</span>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" />
          <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste a passage, e.g. the related-work section of a paper you are reading." />
          <button
            disabled={!text.trim()}
            onClick={() => onOpen({ id: "pasted:" + Date.now().toString(36), title: title.trim() || "Pasted text", text: text.trim() })}
          >
            Read this text
          </button>
        </>
      )}
      {busy && <div className="muted">Loading…</div>}
      {err && <div className="error">{err}</div>}
    </div>
  );
}
