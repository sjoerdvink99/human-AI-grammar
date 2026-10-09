// [model select] (process 2): predict one high-level layout editing action.
// Context = the representations in the preceding state: story_script, the reference layout
// (initial_layout on the first step, candidate_layout afterwards) and user_layout.
import type { Layout, LayoutAction, StoryScript } from '../src/shared/types.ts';
import { describeDifferences, describeLayoutGeometry, LAYOUT_ACTION_SCHEMA, validateAction } from '../src/shared/action.ts';
import { describeConstraint } from '../src/shared/gestures.ts';
import { GROUP_GAP, INNER_GAP } from '../src/shared/optimizer.ts';
import { callModel } from './llm.ts';

const SYSTEM = `You are a layout agent inside a storyline visualization authoring tool.
A storyline shows each character as a line running left to right over time steps; characters in the same scene are drawn as a tight bundle.
A constraint-based optimizer computes layouts. You can steer it with exactly one high-level editing action per turn:
- order {above, below, t0, t1}: keep character "above" above character "below" over time steps t0..t1 (also moves whole scene groups).
- bend {character, t, y}: pull a character's line (and its scene group) to vertical position y at time step t.
- straighten {character, t0, t1}: make a character's line horizontal over t0..t1.
- space {character, t0, t1, gap}: set the vertical gap below that character's scene group over t0..t1 (default gap ${GROUP_GAP}, min ${INNER_GAP}).
Your goal: choose the single next action that makes the CURRENT layout resemble the DESIGNER layout more closely
(relative order of lines, bundle positions, straight segments, spacing), while preserving aesthetic quality
(few crossings, few wiggles, compact height). Prefer actions that fix the largest visible difference first.
Do not repeat an action that was already applied. Use only character ids and time indices that exist.
y grows downward. Answer with the JSON object only.`;

export interface SelectActionInput {
  script: StoryScript;
  reference: Layout;
  user: Layout;
  step: number;
  limit: number;
}

export async function selectLayoutAction({ script, reference, user, step, limit }: SelectActionInput): Promise<LayoutAction> {
  const chars = script.characters.map((c) => `${c.id} (${c.name})`).join(', ');
  const scenes = script.scenes
    .map((s) => `time ${s.time}${s.location ? ` @${s.location}` : ''}: ${s.characters.join(', ')}`)
    .join('\n');
  const applied = reference.constraints.length
    ? reference.constraints.map((c) => `- ${describeConstraint(c)}`).join('\n')
    : '(none — this is the optimizer\'s original layout)';
  const base = `Story: ${script.title}
Characters (id (name)): ${chars}
Time indices: 0..${reference.T - 1} (index i = i-th distinct scene time)
Scenes:
${scenes}

DESIGNER layout (target), per time index lines top-to-bottom as id@y:
${describeLayoutGeometry(user)}

CURRENT layout, per time index:
${describeLayoutGeometry(reference)}

Actions already applied to CURRENT:
${applied}

Where DESIGNER differs from CURRENT:
${describeDifferences(user, reference)}

This is action ${step} of ${limit}. Return the next action.`;

  let prompt = base;
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel({ system: SYSTEM, prompt, schema: LAYOUT_ACTION_SCHEMA });
    try {
      return validateAction(raw, script, reference.T);
    } catch (e) {
      lastError = (e as Error).message;
      prompt = `${base}\n\nYour previous answer ${JSON.stringify(raw)} was invalid: ${lastError}. Return a corrected action.`;
    }
  }
  throw new Error(`The model did not return a valid action: ${lastError}`);
}
