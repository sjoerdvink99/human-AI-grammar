// Deterministic tool steps: extract (beam tree), select (forecast sampling),
// execute (range inputs) and translate (code export).

import { FIELDS, type Row } from './dataset.ts';
import { allowsPrefix, enumeratePaths, graphToRegex, toCharRegex, type ConstraintGraph } from './constraints.ts';
import { STATES, type StateId } from './states.ts';
import { generatePrompt } from './prompts.ts';
import type { Segment } from './types.ts';

// ---------------------------------------------------------------- process 3: tool extract

export interface BeamNode {
  id: string;
  token: string; // first word of the phrase
  text: string;
  state: StateId;
  /** true for nodes on the generated (chosen) path */
  chosen: boolean;
  /** does taking this branch keep the sequence inside the current constraint graph? */
  inGraph: boolean;
  /** segments before this node (beam_path prefix) */
  prefix: Segment[];
  children: BeamNode[];
}

function candidateToken(state: StateId, input: Row): string | null {
  const s = STATES.find((x) => x.id === state)!;
  if (s.field) {
    const v = input[s.field];
    return v ? v.split(/\s+/)[0] : null;
  }
  return s.examples[0] ?? null;
}

/**
 * beam_tree: trunk = the generated segments; at each position, up to `width` alternative
 * branches with other control states that could have been taken (fields of the record not yet
 * verbalised are ranked first).
 */
export function extractBeamTree(input: Row, segments: Segment[], graph: ConstraintGraph, width = 3): BeamNode {
  const root: BeamNode = { id: 'root', token: '⟨s⟩', text: '', state: -1, chosen: true, inGraph: true, prefix: [], children: [] };
  let parent = root;
  segments.forEach((seg, i) => {
    const prefix = segments.slice(0, i);
    const used = new Set(prefix.map((s) => s.state));
    const prefixStates = prefix.map((s) => s.state);
    const alts = STATES.filter((s) => s.id !== seg.state && candidateToken(s.id, input) !== null)
      .map((s) => ({
        s,
        score: (s.field && !used.has(s.id) ? 2 : 0) + (allowsPrefix(graph, [...prefixStates, s.id]) ? 1 : 0) - (s.id === prefixStates[i - 1] ? 5 : 0),
      }))
      .sort((a, b) => b.score - a.score || a.s.id - b.s.id)
      .slice(0, width);
    const trunk: BeamNode = {
      id: `t${i}`,
      token: seg.text.split(/\s+/)[0],
      text: seg.text,
      state: seg.state,
      chosen: true,
      inGraph: allowsPrefix(graph, [...prefixStates, seg.state]),
      prefix,
      children: [],
    };
    parent.children.push(trunk);
    for (const { s } of alts) {
      parent.children.push({
        id: `a${i}_${s.id}`,
        token: candidateToken(s.id, input)!,
        text: '',
        state: s.id,
        chosen: false,
        inGraph: allowsPrefix(graph, [...prefixStates, s.id]),
        prefix,
        children: [],
      });
    }
    parent = trunk;
  });
  return root;
}

// ---------------------------------------------------------------- process 5: tool select

export function sampleRows(dataset: Row[], k: number, seed = Date.now()): Row[] {
  let s = seed % 2147483647 || 1;
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const idx = dataset.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, Math.min(k, dataset.length)).map((i) => dataset[i]);
}

// ---------------------------------------------------------------- process 6: tool execute

/** field_ranges: for each chosen field, the set of values to try. */
export type FieldRanges = Record<string, string[]>;

export function buildRangeInputs(base: Row, ranges: FieldRanges, cap = 12): { rows: Row[]; total: number } {
  const active = Object.entries(ranges).filter(([, vs]) => vs.length > 0);
  let combos: Row[] = [{ ...base }];
  for (const [field, values] of active) {
    combos = combos.flatMap((r) => values.map((v) => ({ ...r, [field]: v })));
  }
  const total = combos.length;
  if (total > cap) {
    const step = total / cap;
    combos = Array.from({ length: cap }, (_, i) => combos[Math.floor(i * step)]);
  }
  return { rows: combos.map((r, i) => ({ ...r, id: `${base.id}-r${i + 1}` })), total };
}

export const RANGE_FIELDS = FIELDS.filter((f) => f.values.length > 0);

// ---------------------------------------------------------------- process 7: tool translate

export function exportCode(graph: ConstraintGraph): string {
  const regex = graphToRegex(graph) ?? '';
  const constraint = regex ? { regex, paths: enumeratePaths(graph) } : null;
  const charRegex = regex ? toCharRegex(regex) : '';
  const promptTemplate = generatePrompt({ __RECORD__: '__RECORD__' }, constraint).replace('__RECORD__: __RECORD__', '{record}');
  return `"""Controlled generator exported from System X.

Generates restaurant descriptions whose control-state sequence follows the constraint graph:
    ${regex || '(unconstrained)'}

Usage:
    pip install anthropic
    export ANTHROPIC_API_KEY=...
    python controlled_generator.py   # runs a demo record
"""
import json
import re

import anthropic

MODEL = "claude-sonnet-5-5"
MAX_ATTEMPTS = 3

CONTROL_STATES = ${JSON.stringify(Object.fromEntries(STATES.map((s) => [s.id, s.hint])), null, 4)}

# Constraint over state ids (state n is encoded as the letter chr(65 + n)).
STATE_REGEX = ${JSON.stringify(regex)}
CHAR_REGEX = ${charRegex ? `re.compile(r"${charRegex}")` : 'None'}

CONSTRAINT_GRAPH = ${JSON.stringify(graph, null, 4)}

PROMPT_TEMPLATE = ${JSON.stringify(promptTemplate)}


def encode(states):
    collapsed = [s for i, s in enumerate(states) if i == 0 or states[i - 1] != s]
    return "".join(chr(65 + s) for s in collapsed)


def satisfies(states):
    return CHAR_REGEX is None or CHAR_REGEX.fullmatch(encode(states)) is not None


def generate(record: dict, client=None):
    """Return (text, segments) for a record, retrying until the constraints are satisfied."""
    client = client or anthropic.Anthropic()
    record_text = "\\n".join(f"{k}: {v}" for k, v in record.items() if v and k != "id")
    prompt = PROMPT_TEMPLATE.replace("{record}", record_text)
    feedback = ""
    for _ in range(MAX_ATTEMPTS):
        msg = client.messages.create(
            model=MODEL,
            max_tokens=1024,
            messages=[{"role": "user", "content": prompt + feedback + "\\nAnswer with the JSON only."}],
        )
        raw = msg.content[0].text
        segments = json.loads(raw[raw.find("{"): raw.rfind("}") + 1])["segments"]
        states = [int(s["state"]) for s in segments]
        if all(str(s) in CONTROL_STATES for s in states) and satisfies(states):
            return " ".join(s["text"] for s in segments), segments
        feedback = f"\\nYour previous state sequence {states} violated the constraint. Try again."
    raise ValueError("no output satisfied the constraint graph")


if __name__ == "__main__":
    demo = ${JSON.stringify({ name: 'The Eagle', eatType: 'pub', food: 'French', area: 'riverside', familyFriendly: 'yes' })}
    print(generate(demo)[0])
`;
}

