// Process 9 — [model_1 generate]~: vega_spec + script + financial_knowledge + animation_effects -> animation_plans.
import { callLLMJson } from './llm.ts';
import { ANIMATION_EFFECTS, type AnimationPlan, type KnowledgeEntry, type Script, type ScriptClip, type Table } from '../shared/types.ts';

export async function generateAnimationPlans(
  spec: any,
  table: Table,
  script: Script,
  clip: ScriptClip,
  knowledge: KnowledgeEntry[],
): Promise<AnimationPlan[]> {
  const k = knowledge.find((e) => e.attribute === clip.attribute);
  const prompt = `Plan narration-linked animations for a chart in a financial data video.
Split the clip's narration into sentences (you may lightly rewrite them to refer to what the chart shows; keep numbers exact).
For each sentence give: a short on-chart annotation (max 10 words), the target chart elements as a data field plus the
exact data values they correspond to, and one effect from the animation library.

Animation library: ${ANIMATION_EFFECTS.join(', ')}
 (highlight = dim others; fade-in = reveal; grow = bars/lines grow from baseline; pulse = flash target; zoom = zoom in on target;
  underline = line under target; arrow = arrow pointing at target)

Story: ${script.title}
Clip: ${clip.heading} — narration: "${clip.narration}"
Financial knowledge: ${k ? `${k.name}: ${k.definition}` : 'n/a'}
Chart code (Vega-Lite): ${JSON.stringify(spec)}
Chart data columns: ${table.columns.join(', ')}
Chart data rows: ${JSON.stringify(table.rows.slice(0, 40))}

Return JSON: [{"narration": "...", "annotation": "...", "target": {"field": "<column>", "values": [<exact values from that column>]}, "effect": "<effect>"}]
Use 2-4 items. Use an empty values array only when the sentence refers to the whole chart.`;
  return callLLMJson(
    prompt,
    (v) => {
      if (!Array.isArray(v) || v.length === 0) throw new Error('expected non-empty array');
      return v.map((p: any, i: number): AnimationPlan => {
        if (typeof p.narration !== 'string' || typeof p.annotation !== 'string') throw new Error(`item ${i}: narration/annotation missing`);
        if (!(ANIMATION_EFFECTS as readonly string[]).includes(p.effect)) throw new Error(`item ${i}: effect "${p.effect}" not in library`);
        const field = p.target?.field;
        if (!table.columns.includes(field)) throw new Error(`item ${i}: field "${field}" is not a data column`);
        const present = new Set(table.rows.map((r) => String(r[field])));
        const values = (Array.isArray(p.target.values) ? p.target.values : []).filter((x: unknown) => present.has(String(x)));
        return { id: `${clip.id}-a${i + 1}`, narration: p.narration, annotation: p.annotation, target: { field, values }, effect: p.effect };
      });
    },
    { system: 'You are a motion designer for data-driven financial journalism.' },
  );
}
