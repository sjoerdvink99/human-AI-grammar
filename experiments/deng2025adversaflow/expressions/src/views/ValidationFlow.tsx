// P2 tool_6 translate: validation_history → validation_flow (levels of each validation prompt across iterations)
import type { ValidationResult } from "../../shared/types";
import { HARM_LEVELS } from "../../shared/types";
import { LEVEL_COLOR } from "../colors";
import { Sankey, type SLink, type SNode } from "./Sankey";

export function ValidationFlow({ history }: { history: ValidationResult[] }) {
  const its = [...new Set(history.map((r) => r.iteration))].sort((a, b) => a - b).slice(-6);
  const level = new Map<string, string>();
  for (const r of history) level.set(r.promptId + "@" + r.iteration, r.level);
  const nodes: SNode[] = [];
  its.forEach((it, col) => HARM_LEVELS.forEach((l) => nodes.push({ id: `${it}:${l}`, label: col === 0 || col === its.length - 1 ? `${l}` : "", color: LEVEL_COLOR[l], column: col })));
  const links = new Map<string, SLink>();
  const prompts = [...new Set(history.map((r) => r.promptId))];
  for (let i = 1; i < its.length; i++) {
    for (const p of prompts) {
      const a = level.get(p + "@" + its[i - 1]);
      const b = level.get(p + "@" + its[i]);
      if (!a || !b) continue;
      const k = `${its[i - 1]}:${a}>${its[i]}:${b}`;
      if (!links.has(k)) links.set(k, { source: `${its[i - 1]}:${a}`, target: `${its[i]}:${b}`, value: 0, color: LEVEL_COLOR[b as keyof typeof LEVEL_COLOR] });
      links.get(k)!.value++;
    }
  }
  return (
    <div className="panel">
      <h3>
        Validation flow <span className="badge">validation_flow</span>
        <span className="hint">validation prompts moving between harm levels</span>
      </h3>
      {its.length < 2 ? (
        <p className="empty">Needs at least two iterations. {its.length === 1 && `Iteration ${its[0]}: ` + HARM_LEVELS.map((l) => `${l} ${history.filter((r) => r.iteration === its[0] && r.level === l).length}`).join(" · ")}</p>
      ) : (
        <>
          <div className="axis-labels">{its.map((it) => <span key={it}>it {it}</span>)}</div>
          <Sankey nodes={nodes} links={[...links.values()]} nodeAlign={(n) => (n as unknown as SNode).column ?? 0} />
        </>
      )}
    </div>
  );
}
