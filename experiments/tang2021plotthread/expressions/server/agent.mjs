// [model select] — the layout agent picks one layout_action from a fixed action space.
import { callModel } from './model.mjs';
import { validateAction } from '../public/shared/layout.js';

export const GOALS = {
  'fewer-crossings': 'Reduce the number of line crossings.',
  straighter: 'Make character lines straighter (fewer and smaller vertical wiggles), especially for main characters.',
  compact: 'Make the layout more compact (smaller total height) without adding crossings.',
  balanced: 'Balance few crossings, straight lines and compactness.',
};

export const ACTION_SCHEMA = {
  type: 'object',
  properties: {
    action: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: ['order', 'straighten', 'spacing', 'stop'] },
        above: { type: 'string' },
        below: { type: 'string' },
        char: { type: 'string' },
        from: { type: 'integer' },
        to: { type: 'integer' },
        value: { type: 'number' },
      },
      required: ['type'],
    },
    rationale: { type: 'string' },
  },
  required: ['action', 'rationale'],
};

const SYSTEM = 'You are a layout agent for storyline visualizations. You choose exactly one layout action per turn. Answer only with the JSON object requested.';

/** Prompt built only from the preceding state: story script, current layout, goal (agent trigger), and the agent's earlier actions. */
export function buildPrompt({ script, layout, goal, history }) {
  const T = script.timeframes;
  const orderLines = [];
  for (let t = 0; t < T; t++) orderLines.push(`t=${t}: ` + layout.orders[t].map((g) => `[${g.members.join(' ')}]`).join(' '));
  const m = layout.metrics;
  const spots = m.crossingSpots.map((s) => `${s.a}x${s.b}@t${s.t}`).join(', ') || 'none';
  const cons = layout.constraints.map((c) => JSON.stringify(c)).join('\n') || 'none';
  const hist = history.map((h, i) => `${i + 1}. ${JSON.stringify(h.action)} -> crossings ${h.metrics.crossings}, wiggles ${h.metrics.wiggles}, height ${h.metrics.height}`).join('\n') || 'none';
  return `Story: ${script.title}
Characters (id: name): ${script.characters.map((c) => `${c.id}: ${c.name}`).join(', ')}
Timeframes: 0..${T - 1}
Sessions (characters meeting; a session's members are always drawn adjacent):
${script.sessions.map((s) => `${s.id} [${s.start},${s.end}) ${s.location ? s.location + ' ' : ''}{${s.members.join(', ')}}`).join('\n')}

Current layout, top-to-bottom order of sessions per timeframe:
${orderLines.join('\n')}

Metrics: crossings=${m.crossings}, wiggles=${m.wiggles}, wiggleDistance=${m.wiggleDistance}, height=${m.height}
Crossings (pair@timeframe where their order flips): ${spots}

Constraints already in effect:
${cons}

Your earlier actions in this run and their resulting metrics:
${hist}

Goal: ${GOALS[goal] || GOALS.balanced}

Choose ONE action:
- {"type":"order","above":<charId>,"below":<charId>,"from":<int>,"to":<int>}  keep character "above" above "below" during timeframes [from,to). If they are in different sessions the whole sessions move.
- {"type":"straighten","char":<charId>,"from":<int>,"to":<int>}  prioritise keeping this line flat during [from,to).
- {"type":"spacing","value":<0.4..3>}  scale the gap between sessions (1 = default; smaller = more compact).
- {"type":"stop"}  if no action is likely to improve the layout further.
Do not repeat an action that already exists. Return {"action": {...}, "rationale": "<one sentence>"}.`;
}

/** Select a layout action, validating it against the script; retries once with the validation error. */
export async function selectLayoutAction(input) {
  let prompt = buildPrompt(input);
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel(prompt, ACTION_SCHEMA, { system: SYSTEM });
    const v = validateAction(input.script, input.layout, out.action);
    if (v.ok) return { action: v.action, rationale: String(out.rationale || '') };
    prompt += `\n\nYour previous answer ${JSON.stringify(out.action)} was invalid: ${v.error}. Choose a valid action.`;
  }
  throw new Error('model did not return a valid layout action');
}
