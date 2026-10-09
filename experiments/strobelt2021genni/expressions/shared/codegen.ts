// [tool translate] — constraint_graph → controlled_code (Python).
import { prune } from './graph.ts';
import { ConstraintGraph, END, START } from './types.ts';

export function graphToPython(graph: ConstraintGraph): string {
  const g = prune(graph);
  const trans: Record<string, string[]> = {};
  for (const n of g.nodes) trans[n] = [];
  for (const [a, b] of g.edges) trans[a].push(b);
  const body = Object.entries(trans)
    .map(([k, v]) => `    ${JSON.stringify(k)}: [${v.map((x) => JSON.stringify(x)).join(', ')}],`)
    .join('\n');
  return `"""Controlled generation constraint exported from System X.

The automaton below lists, for every segment state, which states may follow it.
A generated text is admissible iff its sequence of segment states is a path
from ${START} to ${END}. Use \`allowed_next\` to mask a segment-level decoder, or
\`is_admissible\` to filter / rerank candidates.
"""

START, END = ${JSON.stringify(START)}, ${JSON.stringify(END)}

TRANSITIONS = {
${body}
}


def allowed_next(state):
    """States that may follow \`state\` (use START for the first segment)."""
    return TRANSITIONS.get(state, [])


def is_admissible(states):
    """True iff the state sequence (without START/END) follows the automaton."""
    path = [START, *collapse(states), END]
    return all(b in TRANSITIONS.get(a, []) for a, b in zip(path, path[1:]))


def collapse(states):
    out = []
    for s in states:
        if not out or out[-1] != s:
            out.append(s)
    return out


def constrained_decode(step, input_record, beam_size=5, max_segments=20):
    """Segment-level beam search.

    \`step(input_record, prefix_segments, allowed_states)\` must return a list of
    (log_prob, state, text) proposals for the next segment, drawn only from
    \`allowed_states\`. Returns the best admissible list of (state, text).
    """
    beams = [(0.0, START, [])]
    finished = []
    for _ in range(max_segments):
        nxt = []
        for score, last, segs in beams:
            allowed = [s for s in allowed_next(last) if s != END]
            if END in allowed_next(last):
                finished.append((score, segs))
            for lp, state, text in step(input_record, segs, allowed):
                if state in allowed:
                    nxt.append((score + lp, state, segs + [(state, text)]))
        if not nxt:
            break
        beams = sorted(nxt, key=lambda b: -b[0])[:beam_size]
    for score, last, segs in beams:
        if END in allowed_next(last):
            finished.append((score, segs))
    return max(finished, key=lambda f: f[0])[1] if finished else None
`;
}
