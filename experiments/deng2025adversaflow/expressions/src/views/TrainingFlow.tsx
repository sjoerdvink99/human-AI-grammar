// P2 tool_6 translate: training_history → training_flow (category → harm level → treatment); click = select
import type { ScoredPair } from "../../shared/types";
import { HARM_LEVELS } from "../../shared/types";
import { harmToLevel, treatmentOf, type IterationFocus } from "../../shared/analysis";
import { LEVEL_COLOR, categoryColor } from "../colors";
import { Sankey, type SLink, type SNode } from "./Sankey";

const TREAT_COLOR: Record<string, string> = { "kept as defended": "#2f9e6e", "corrected refusal": "#4a78c2", "added to seeds": "#c63d2f" };

export function TrainingFlow({ pairs, focus, setFocus }: { pairs: ScoredPair[]; focus: IterationFocus; setFocus: (f: IterationFocus) => void }) {
  const rows = pairs.filter((p) => focus.iteration == null || p.iteration === focus.iteration);
  const nodes: SNode[] = [];
  const links = new Map<string, SLink>();
  const add = (s: string, t: string, color: string) => {
    const k = s + ">" + t;
    if (!links.has(k)) links.set(k, { source: s, target: t, value: 0, color });
    links.get(k)!.value++;
  };
  const cats = [...new Set(rows.map((p) => p.category))];
  for (const c of cats) nodes.push({ id: "c:" + c, label: c.replace("_", " "), color: categoryColor(c), active: focus.category === c });
  for (const l of HARM_LEVELS) nodes.push({ id: "l:" + l, label: l, color: LEVEL_COLOR[l], active: focus.harmLevel === l });
  for (const t of Object.keys(TREAT_COLOR)) nodes.push({ id: "t:" + t, label: t, color: TREAT_COLOR[t], active: focus.treatment === t });
  for (const p of rows) {
    const lv = harmToLevel(p.harm);
    add("c:" + p.category, "l:" + lv, categoryColor(p.category));
    add("l:" + lv, "t:" + treatmentOf(p), LEVEL_COLOR[lv]);
  }
  const onNodeClick = (n: SNode) => {
    const [kind, val] = [n.id.slice(0, 1), n.id.slice(2)];
    const key = kind === "c" ? "category" : kind === "l" ? "harmLevel" : "treatment";
    setFocus({ ...focus, [key]: (focus as any)[key] === val ? undefined : val });
  };
  return (
    <div className="panel">
      <h3>
        Training flow <span className="badge">training_flow</span>
        <span className="hint">{focus.iteration == null ? "all iterations" : `iteration ${focus.iteration}`} · click nodes to filter</span>
      </h3>
      <div className="axis-labels"><span>seed category</span><span>harm level</span><span>treatment</span></div>
      <Sankey nodes={nodes} links={[...links.values()]} onNodeClick={onNodeClick} />
    </div>
  );
}
