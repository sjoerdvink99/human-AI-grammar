// Process 4: explore image styles and append modifiers.
// human specify (style_query_modifiers) -> tool_1 match (example_images + example_prompts)
// -> human select (hovered_example) -> tool_1 extract (inspected_example_prompt)
// -> human select (chosen_style_modifiers) -> tool_1 modify (append to prompt).
import { useEffect, useRef, useState } from "react";
import { phrases } from "../../shared/prompt";
import type { DbEntry } from "../../shared/types";
import { api, svgUrl } from "../lib/api";

interface Props {
  popularModifiers: string[];
  styleQuery: string[];
  setStyleQuery: (q: string[]) => void;
  onAppend: (mods: string[]) => void;
}

type Example = DbEntry & { matched: string[] };

export function StyleExplorer({ popularModifiers, styleQuery, setStyleQuery, onAppend }: Props) {
  const [custom, setCustom] = useState("");
  const [examples, setExamples] = useState<Example[]>([]);
  const [images, setImages] = useState<Record<string, string | "error">>({});
  const [hovered, setHovered] = useState<Example | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const requested = useRef(new Set<string>());

  // tool_1 match runs whenever the style query changes
  useEffect(() => {
    if (!styleQuery.length) {
      setExamples([]);
      return;
    }
    let cancelled = false;
    api.examples(styleQuery).then(
      (r) => !cancelled && (setExamples(r.examples), setError(null)),
      (e) => !cancelled && setError(e.message),
    );
    return () => {
      cancelled = true;
    };
  }, [styleQuery]);

  useEffect(() => {
    for (const ex of examples) {
      if (requested.current.has(ex.id)) continue;
      requested.current.add(ex.id);
      api.exampleImage(ex.id).then(
        (r) => setImages((m) => ({ ...m, [ex.id]: r.svg })),
        () => {
          requested.current.delete(ex.id);
          setImages((m) => ({ ...m, [ex.id]: "error" }));
        },
      );
    }
  }, [examples]);

  const addQuery = (m: string) => {
    const t = m.trim().toLowerCase();
    if (t && !styleQuery.includes(t)) setStyleQuery([...styleQuery, t]);
  };

  const inspected = hovered ? phrases(hovered.prompt).map((p) => p.text) : [];

  return (
    <section className="panel">
      <h2>Style explorer</h2>
      <div className="chips">
        {styleQuery.map((q) => (
          <span key={q} className="chip active">
            <span className="chip-label">{q}</span>
            <button className="chip-x" onClick={() => setStyleQuery(styleQuery.filter((x) => x !== q))}>×</button>
          </span>
        ))}
        {!styleQuery.length && <span className="muted">Pick modifiers from your prompt, the popular list, or type your own.</span>}
      </div>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          addQuery(custom);
          setCustom("");
        }}
      >
        <input type="text" value={custom} placeholder="Add a modifier…" onChange={(e) => setCustom(e.target.value)} />
        <button className="small" type="submit">Add</button>
      </form>
      {error && <div className="error">{error}</div>}

      {examples.length > 0 && (
        <div className="gallery">
          {examples.map((ex) => {
            const img = images[ex.id];
            return (
              <div
                key={ex.id}
                className={`thumb ${hovered?.id === ex.id ? "active" : ""}`}
                onMouseEnter={() => {
                  if (hovered?.id !== ex.id) setChosen([]);
                  setHovered(ex);
                }}
              >
                {img && img !== "error" ? (
                  <img src={svgUrl(img)} alt={ex.prompt} />
                ) : (
                  <div className="thumb-loading">{img === "error" ? "image failed" : <span className="spinner inline" />}</div>
                )}
                <div className="thumb-cap">{ex.matched.join(" · ")}</div>
              </div>
            );
          })}
        </div>
      )}
      {styleQuery.length > 0 && examples.length === 0 && !error && <div className="muted">No DiffusionDB prompts use these modifiers.</div>}

      {hovered && (
        <div className="inspect">
          <div className="label">Example prompt — tick modifiers to append</div>
          <div className="chips">
            {inspected.map((ph, i) => (
              <label key={`${ph}-${i}`} className={`chip check ${chosen.includes(ph) ? "active" : ""}`}>
                <input
                  type="checkbox"
                  checked={chosen.includes(ph)}
                  onChange={(e) => setChosen(e.target.checked ? [...chosen, ph] : chosen.filter((c) => c !== ph))}
                />
                {ph}
              </label>
            ))}
          </div>
          <button
            className="small"
            disabled={!chosen.length}
            onClick={() => {
              onAppend(chosen);
              setChosen([]);
            }}
          >
            + Append {chosen.length || ""} to prompt
          </button>
        </div>
      )}

      <div className="label">Popular modifiers (DiffusionDB)</div>
      <div className="chips popular">
        {popularModifiers.map((m) => (
          <button key={m} className="chip-btn" onClick={() => addQuery(m)} title="Explore this style">
            {m}
          </button>
        ))}
      </div>
    </section>
  );
}
