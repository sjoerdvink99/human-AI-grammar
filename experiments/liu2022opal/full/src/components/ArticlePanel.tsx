import { useState } from "react";
import type { ConceptKind, GenerationSource, Suggestions } from "../../shared/types.ts";
import { Chip } from "./Chip.tsx";

export type SelectionKey = "keyword" | "tone" | "keywordIcon" | "toneIcon";
export type Selections = Record<SelectionKey, string[]>;
/** keyword_icons_1* / tone_icons_1*, kept per expanded term */
export type Expansions = Record<ConceptKind, Record<string, string[]>>;

interface Props {
  headline: string;
  article: string;
  setHeadline: (s: string) => void;
  setArticle: (s: string) => void;
  onAnalyze: () => void;
  analyzing: boolean;
  suggestions: Suggestions | null;
  expansions: Expansions;
  expanding: string | null;
  onExpand: (kind: ConceptKind, term: string) => void;
  onCollapse: (kind: ConceptKind, term: string) => void;
  selections: Selections;
  toggle: (key: SelectionKey, item: string) => void;
  onGenerate: (source: GenerationSource, subjects: string[]) => void;
  nStyles: number;
}

export function ArticlePanel(p: Props) {
  const [editing, setEditing] = useState(!p.suggestions);

  const genButton = (key: SelectionKey, label: string) => {
    const n = p.selections[key].length;
    return (
      <button className="primary small" disabled={!n} onClick={() => p.onGenerate(key, p.selections[key])}>
        Illustrate {n || ""} {label} {n ? `(${n * p.nStyles} images)` : ""}
      </button>
    );
  };

  const conceptGroups = (kind: ConceptKind) => {
    const key: SelectionKey = kind === "keyword" ? "keywordIcon" : "toneIcon";
    const entries = Object.entries(p.expansions[kind]);
    if (!entries.length) return null;
    return (
      <div className="concepts">
        <div className="section-head">
          <h4>Visual concepts from {kind}s</h4>
          {genButton(key, "concepts")}
        </div>
        {entries.map(([term, concepts]) => (
          <div key={term} className="concept-group">
            <div className="concept-term">
              <span>{term}</span>
              <button className="link" onClick={() => p.onCollapse(kind, term)} title="Hide">
                ✕
              </button>
            </div>
            <div className="chips">
              {concepts.map((c) => (
                <Chip key={c} label={c} variant="concept" selected={p.selections[key].includes(c)} onToggle={() => p.toggle(key, c)} />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  };

  const list = (kind: ConceptKind, items: string[]) => (
    <div className="chips">
      {items.map((t) => (
        <Chip
          key={t}
          label={t}
          variant={kind}
          selected={p.selections[kind].includes(t)}
          onToggle={() => p.toggle(kind, t)}
          onExpand={() => (p.expansions[kind][t] ? p.onCollapse(kind, t) : p.onExpand(kind, t))}
          expanded={!!p.expansions[kind][t]}
          expanding={p.expanding === `${kind}:${t}`}
        />
      ))}
    </div>
  );

  return (
    <section className="panel article-panel">
      <h2>Article</h2>
      {editing || !p.suggestions ? (
        <div className="article-form">
          <input placeholder="Headline" value={p.headline} onChange={(e) => p.setHeadline(e.target.value)} />
          <textarea
            placeholder="Paste the article text here…"
            value={p.article}
            onChange={(e) => p.setArticle(e.target.value)}
            rows={12}
          />
          <button
            className="primary"
            disabled={p.analyzing || p.article.trim().length < 40}
            onClick={() => {
              p.onAnalyze();
              setEditing(false);
            }}
          >
            {p.analyzing ? "Analyzing…" : "Analyze article"}
          </button>
          <p className="hint">Suggests 10 keywords and 10 emotional tones. The headline is also illustrated directly.</p>
        </div>
      ) : (
        <div className="article-summary">
          <strong>{p.headline || "(no headline)"}</strong>
          <p>{p.article.slice(0, 220)}{p.article.length > 220 ? "…" : ""}</p>
          <button className="link" onClick={() => setEditing(true)}>
            Edit article
          </button>
        </div>
      )}

      {p.analyzing && <div className="loading">model_1 is reading the article…</div>}

      {p.suggestions && (
        <>
          <div className="section-head">
            <h3>Keywords</h3>
            {genButton("keyword", "keywords")}
          </div>
          {list("keyword", p.suggestions.keywords)}
          {conceptGroups("keyword")}

          <div className="section-head">
            <h3>Emotional tones</h3>
            {genButton("tone", "tones")}
          </div>
          {list("tone", p.suggestions.tones)}
          {conceptGroups("tone")}
          <p className="hint">Click a word to select it · ⤢ expands it into visual concepts · each selection is drawn in the {p.nStyles} default styles.</p>
        </>
      )}
    </section>
  );
}
