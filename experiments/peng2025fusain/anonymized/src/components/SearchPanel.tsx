/** P1: (r1: instruction language) -> [tool_3 match] -> (r2: artifact visual)* */
import { useState } from "react";
import { searchImages } from "../api";
import type { ReferenceImage } from "../state";

interface Props {
  activeId: string | null;
  onOpen: (img: ReferenceImage) => void;
}

export default function SearchPanel({ activeId, onOpen }: Props) {
  const [r1, setR1] = useState("");
  const [r2, setR2] = useState<ReferenceImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [searched, setSearched] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!r1.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await searchImages(r1);
      setR2(res.results);
      setOffline(res.offline);
      setSearched(r1);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <h2>Find references</h2>
      <form onSubmit={submit} className="row">
        <input value={r1} onChange={(e) => setR1(e.target.value)} placeholder="e.g. lighthouse at dusk" aria-label="Search query" />
        <button type="submit" disabled={busy}>
          {busy ? "…" : "Search"}
        </button>
      </form>
      {err && <p className="error">{err}</p>}
      {offline && <p className="hint">Image index unreachable — showing offline samples.</p>}
      {searched && !busy && r2.length === 0 && <p className="hint">No images for “{searched}”.</p>}
      <div className="results">
        {r2.map((img) => (
          <button key={img.id} className={`thumb ${activeId === img.id ? "on" : ""}`} onClick={() => onOpen(img)} title={img.title}>
            <img src={img.src} alt={img.title} loading="lazy" />
          </button>
        ))}
      </div>
    </section>
  );
}
