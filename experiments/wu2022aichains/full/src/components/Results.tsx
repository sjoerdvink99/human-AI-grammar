// Result panels for preset chains: flashcards (Process 5), metaphors (Process 6), Vega-Lite before/after (Process 7).
import { useEffect, useRef, useState } from "react";
import type { Chain } from "../chain/types";
import { currentValue } from "../chain/types";
import { getLayer } from "../chain/engine";

const list = (c: Chain, id: string) => {
  const v = currentValue(getLayer(c, id));
  return Array.isArray(v) ? v : [];
};

export function Flashcards({ chain }: { chain: Chain }) {
  const en = list(chain, "english_examples");
  const fr = list(chain, "french_examples");
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});
  if (!en.length) return <p className="placeholder">Run the chain to create flashcards.</p>;
  return (
    <div className="cards">
      {en.map((e, i) => (
        <button key={i} className={`card ${flipped[i] ? "flipped" : ""}`} onClick={() => setFlipped((f) => ({ ...f, [i]: !f[i] }))}>
          <span className="lang">{flipped[i] ? "FR" : "EN"}</span>
          {flipped[i] ? fr[i] ?? <em>not translated yet</em> : e}
        </button>
      ))}
      {fr.length > 0 && fr.length !== en.length && <p className="error">English and French lists are not aligned ({en.length} vs {fr.length}). Re-run the translation step.</p>}
    </div>
  );
}

export function Metaphors({ chain }: { chain: Chain }) {
  const traits = list(chain, "traits");
  const mets = list(chain, "metaphors");
  if (!mets.length) return <p className="placeholder">Run the chain to generate metaphors.</p>;
  return (
    <table className="pairs">
      <thead><tr><th>Trait</th><th>Metaphor</th></tr></thead>
      <tbody>{mets.map((m, i) => <tr key={i}><td>{traits[i] ?? ""}</td><td>{m}</td></tr>)}</tbody>
    </table>
  );
}

export function VegaResult({ chain }: { chain: Chain }) {
  const l = getLayer(chain, "vegalite_spec");
  if (!l || !l.versions.length) return null;
  const first = l.versions[0].value as string;
  const cur = l.versions[l.current].value as string;
  return (
    <div className="vega-pair">
      <div><div className="cmp-label">vegalite_spec_1 (original)</div><VegaPreview spec={first} /></div>
      {l.versions.length > 1 && <div><div className="cmp-label">vegalite_spec_{l.current + 1} (current)</div><VegaPreview spec={cur} /></div>}
    </div>
  );
}

function VegaPreview({ spec }: { spec: string }) {
  const el = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    let view: { finalize: () => void } | undefined;
    setErr(null);
    (async () => {
      try {
        const parsed = JSON.parse(spec);
        const { default: embed } = await import("vega-embed");
        if (cancelled || !el.current) return;
        const r = await embed(el.current, parsed, { actions: false, width: 300, height: 200 } as never);
        view = r.view;
      } catch (e) {
        if (!cancelled) setErr(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => { cancelled = true; view?.finalize(); };
  }, [spec]);
  return <div className="vega">{err ? <div className="error">Cannot render: {err}</div> : <div ref={el} />}</div>;
}
