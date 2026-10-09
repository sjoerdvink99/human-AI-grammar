// Process 2 (loop): (r4 + r1) → [human specify] r5 → [tool_1 compose] r6 → [model_1 generate]~ r7 → [tool_1 modify] → (r4 + r1)
import { useState } from "react";
import { EXPAND_STRATEGIES, STRATEGY_HELP, type ExpandStrategy, type ExpansionRecord } from "../../shared/types";
import { applyExpansion, findNode } from "../../shared/tools";
import { api } from "../api";
import type { Shared } from "../App";

export function ExpandPanel({ s, onPrompt }: { s: Shared; onPrompt(p: string): void }) {
  const [strategy, setStrategy] = useState<ExpandStrategy>("broaden"); // r5
  const [log, setLog] = useState<{ strategy: ExpandStrategy; rec: ExpansionRecord; summary: string }[]>([]); // earlier r7 rounds

  const expand = () =>
    s.run("Expanding map", async () => {
      const { prompt, output } = await api.expand(s.graph, s.topic, strategy);
      onPrompt(prompt);
      const next = applyExpansion(s.graph, output); // throws on invalid ids → error bar, graph unchanged
      const summary =
        output.action === "link"
          ? `Linked “${findNode(s.graph, output.sourceId)?.title}” → “${findNode(s.graph, output.targetId)?.title}” (${output.relation || "relates to"})`
          : `Added “${output.title}” under “${findNode(s.graph, output.parentId)?.title ?? s.topic}”`;
      s.setGraph(next);
      setLog((l) => [{ strategy, rec: output, summary }, ...l].slice(0, 20));
    });

  return (
    <section className="panel">
      <h3>Expand the map</h3>
      <div className="segmented" role="radiogroup" aria-label="Expansion strategy">
        {EXPAND_STRATEGIES.map((st) => (
          <button key={st} role="radio" aria-checked={strategy === st} className={strategy === st ? "on" : ""} onClick={() => setStrategy(st)} title={STRATEGY_HELP[st]}>
            {st}
          </button>
        ))}
      </div>
      <p className="hint">{STRATEGY_HELP[strategy]}.</p>
      <button className="primary" disabled={!!s.busy} onClick={expand}>
        {log.length ? "Expand again" : "Expand"}
      </button>
      {log.length > 0 && (
        <ol className="log">
          {log.map((l, i) => (
            <li key={i}>
              <span className="tag">{l.strategy}</span> {l.summary}
              <div className="rationale">{l.rec.rationale}</div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
