// Renders (highlighted_script: artifact visual), produced by [tool translate].
import { useMemo, useState } from "react";
import type { MatchedSpan, Premise } from "../../shared/types";
import { translateHighlight } from "../../shared/tools";

const KIND_LABEL = { key_message: "Key message", character: "Character", setting: "Setting", angle: "Angle" } as const;

export function HighlightedScript({ script, spans, premise }: { script: string; spans: MatchedSpan[]; premise: Premise }) {
  const hs = useMemo(() => translateHighlight(script, spans, premise), [script, spans, premise]);
  const [focus, setFocus] = useState<string | null>(null);
  const keyOf = (k: string, e: string) => `${k}|${e}`;

  return (
    <div className="highlight-layout">
      <pre className="script-view">
        {hs.segments.map((s, i) =>
          s.span ? (
            <mark
              key={i}
              style={{
                background: s.color,
                opacity: focus && focus !== keyOf(s.span.element_kind, s.span.element) ? 0.25 : 1,
              }}
              title={`${KIND_LABEL[s.span.element_kind]}: ${s.span.element}`}
            >
              {s.text}
            </mark>
          ) : (
            <span key={i}>{s.text}</span>
          ),
        )}
      </pre>
      <aside className="legend">
        <h3>Premise coverage</h3>
        <p className="muted">Hover an element to focus its spans. Elements with no match are flagged.</p>
        {hs.coverage.map((c) => (
          <div
            key={keyOf(c.kind, c.element)}
            className={`legend-item ${c.count === 0 ? "missing" : ""}`}
            onMouseEnter={() => setFocus(keyOf(c.kind, c.element))}
            onMouseLeave={() => setFocus(null)}
          >
            <span className="swatch" style={{ background: c.color }} />
            <div>
              <small>{KIND_LABEL[c.kind]}</small>
              <div>{c.element}</div>
            </div>
            <span className="count">{c.count === 0 ? "not found" : `${c.count}×`}</span>
          </div>
        ))}
      </aside>
    </div>
  );
}
