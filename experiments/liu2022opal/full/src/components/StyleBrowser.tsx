import { useEffect, useState } from "react";
import type { GenerationSource, StyleMatch } from "../../shared/types.ts";
import { api } from "../api.ts";

interface Props {
  subjectPalette: string[];
  defaultExplorerStyles: string[];
  kbStatus: string;
  onGenerate: (source: GenerationSource, subjects: string[], styles: string[]) => void;
}

type Tab = "recommended" | "search" | "predefined";

function StyleList({
  styles,
  selected,
  toggle,
}: {
  styles: { name: string; description?: string; score?: number }[];
  selected: string[];
  toggle: (s: string) => void;
}) {
  return (
    <ul className="style-list">
      {styles.map((s) => (
        <li key={s.name} className={selected.includes(s.name) ? "selected" : ""} onClick={() => toggle(s.name)}>
          <input type="checkbox" readOnly checked={selected.includes(s.name)} />
          <div>
            <div className="style-name">
              {s.name}
              {s.score !== undefined && <span className="score" style={{ width: `${Math.max(4, s.score * 60)}px` }} title={`similarity ${s.score.toFixed(2)}`} />}
            </div>
            {s.description && <div className="style-desc">{s.description}</div>}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function StyleBrowser({ subjectPalette, defaultExplorerStyles, kbStatus, onGenerate }: Props) {
  // style_subject_1 / searched_style_subject_1 / default_style_subject_1 share one subject picker
  const [subject, setSubject] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("recommended");
  // subject_style_recommendations_1*
  const [recommended, setRecommended] = useState<StyleMatch[]>([]);
  const [recLoading, setRecLoading] = useState(false);
  // style_query_1 → style_recommendations_1*
  const [query, setQuery] = useState("");
  const [searched, setSearched] = useState<StyleMatch[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // selected_subject_styles_1*, selected_searched_styles_1*, selected_explorer_styles_1*
  const [sel, setSel] = useState<Record<Tab, string[]>>({ recommended: [], search: [], predefined: [] });

  useEffect(() => {
    if (subject && !subjectPalette.includes(subject)) setSubject(null);
  }, [subjectPalette, subject]);

  // Process 10: selecting a subject triggers model_2 translate + tool_2 match.
  async function pickSubject(s: string) {
    setSubject(s);
    setTab("recommended");
    setRecommended([]);
    setSel((x) => ({ ...x, recommended: [] }));
    setError(null);
    setRecLoading(true);
    try {
      setRecommended((await api.stylesForSubject(s)).matches);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRecLoading(false);
    }
  }

  // Process 9: human specify query → model_2 translate → tool_2 match.
  async function search() {
    if (!query.trim()) return;
    setError(null);
    setSearchLoading(true);
    setSel((x) => ({ ...x, search: [] }));
    try {
      setSearched((await api.searchStyles(query)).matches);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearchLoading(false);
    }
  }

  const toggle = (t: Tab) => (s: string) =>
    setSel((x) => ({ ...x, [t]: x[t].includes(s) ? x[t].filter((v) => v !== s) : [...x[t], s] }));

  const source: Record<Tab, GenerationSource> = { recommended: "subjectStyle", search: "searchedStyle", predefined: "defaultStyle" };
  const chosen = sel[tab];

  return (
    <div className="style-browser">
      <h4>Subject palette</h4>
      {subjectPalette.length ? (
        <div className="chips">
          {subjectPalette.map((s) => (
            <span key={s} className={`chip chip-palette ${subject === s ? "selected" : ""}`}>
              <button className="chip-label" onClick={() => pickSubject(s)}>
                {s}
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="hint">Select keywords, tones or visual concepts in the article panel — they collect here as subjects.</p>
      )}

      <div className="tabs sub">
        {(["recommended", "search", "predefined"] as Tab[]).map((t) => (
          <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
            {t === "recommended" ? "Recommended for subject" : t === "search" ? "Search styles" : "Predefined styles"}
          </button>
        ))}
      </div>
      {kbStatus === "building" && tab !== "predefined" && <p className="hint">The style knowledge base is still being built on the server…</p>}
      {error && <p className="error">{error}</p>}

      {tab === "recommended" &&
        (!subject ? (
          <p className="hint">Click a subject in the palette to find styles that suit it.</p>
        ) : recLoading ? (
          <div className="loading">Finding styles for “{subject}”…</div>
        ) : (
          <StyleList styles={recommended} selected={sel.recommended} toggle={toggle("recommended")} />
        ))}

      {tab === "search" && (
        <>
          <form
            className="search-row"
            onSubmit={(e) => {
              e.preventDefault();
              search();
            }}
          >
            <input placeholder="Describe a style, e.g. “moody and grainy, hand-made”" value={query} onChange={(e) => setQuery(e.target.value)} />
            <button disabled={searchLoading || !query.trim()}>{searchLoading ? "…" : "Search"}</button>
          </form>
          {searchLoading ? <div className="loading">Searching styles…</div> : <StyleList styles={searched} selected={sel.search} toggle={toggle("search")} />}
        </>
      )}

      {tab === "predefined" && (
        <StyleList styles={defaultExplorerStyles.map((name) => ({ name }))} selected={sel.predefined} toggle={toggle("predefined")} />
      )}

      <div className="generate-bar">
        <span>
          {subject ? <>Subject: <strong>{subject}</strong></> : "No subject selected"} · {chosen.length} style{chosen.length === 1 ? "" : "s"}
        </span>
        <button className="primary" disabled={!subject || !chosen.length} onClick={() => subject && onGenerate(source[tab], [subject], chosen)}>
          Generate {chosen.length || ""} image{chosen.length === 1 ? "" : "s"}
        </button>
      </div>
    </div>
  );
}
