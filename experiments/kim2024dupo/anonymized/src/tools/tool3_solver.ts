// tool_3 — constraint solver. `[tool_3 execute]`: runs a constraint program (r8 / r16, formal)
// and returns its best answer sets (r9* / r17*, formal).
//
// Program language (one statement per line, `%` starts a comment):
//   field "<name>" <type> card <n>
//   mark <m> | <m> ...
//   channel <c> | <c> ...
//   slot <id> [optional] [extra] field <"name"|?> channel <c|?> aggregate <a|?> bin <true|false|?>
//   hard <constraint>
//   soft <constraint> <weight>
//   anchor mark <m>
//   anchor slot <id> "<field>" <channel> <aggregate> <true|false>
//   maxedits <n>
//   optimize top <k>
import {
  AGGREGATES,
  CHANNELS,
  DATA_SOFT,
  HARD_CONSTRAINTS,
  MARKS,
  type Aggregate,
  type Channel,
  type Encoding,
  type FieldType,
  type HardConstraint,
  type Mark,
  type SoftConstraint,
  type Solution,
  type Weights,
} from '../types';
import { checkEncodingLocal, checkHard, staticViolations, weightedCost, type FieldInfo } from './constraints';

interface Slot {
  id: string;
  optional: boolean;
  extra: boolean;
  field: string | '?';
  channel: Channel | '?';
  aggregate: Aggregate | '?';
  bin: boolean | '?';
}

export interface Problem {
  fields: FieldInfo[];
  marks: Mark[];
  channels: Channel[];
  slots: Slot[];
  hard: Record<HardConstraint, boolean>;
  weights: Partial<Weights>;
  anchor?: { mark?: Mark; slots: Record<string, { field: string; channel: Channel; aggregate: Aggregate; bin: boolean }> };
  maxEdits: number;
  topK: number;
}

export class ProgramError extends Error {}

function tokenize(line: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] !== undefined ? `"${m[1].replace(/\\"/g, '"')}` : m[2]);
  return out;
}
const unq = (t: string) => (t.startsWith('"') ? t.slice(1) : t);

export function parseProgram(text: string): Problem {
  const p: Problem = {
    fields: [],
    marks: [],
    channels: [],
    slots: [],
    hard: Object.fromEntries(Object.keys(HARD_CONSTRAINTS).map((k) => [k, false])) as Record<HardConstraint, boolean>,
    weights: {},
    maxEdits: Infinity,
    topK: 30,
  };
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/%.*$/, '').trim();
    if (!line) return;
    const t = tokenize(line).filter((x) => x !== '|');
    const fail = (msg: string) => {
      throw new ProgramError(`line ${i + 1}: ${msg}: ${raw.trim()}`);
    };
    switch (t[0]) {
      case 'field':
        p.fields.push({ name: unq(t[1]), type: t[2] as FieldType, cardinality: Number(t[4]) });
        break;
      case 'mark':
        for (const m of t.slice(1)) {
          if (!MARKS.includes(m as Mark)) fail('unknown mark');
          p.marks.push(m as Mark);
        }
        break;
      case 'channel':
        for (const c of t.slice(1)) {
          if (!CHANNELS.includes(c as Channel)) fail('unknown channel');
          p.channels.push(c as Channel);
        }
        break;
      case 'slot': {
        const s: Slot = { id: t[1], optional: false, extra: false, field: '?', channel: '?', aggregate: '?', bin: '?' };
        for (let j = 2; j < t.length; j++) {
          const k = t[j];
          if (k === 'optional') s.optional = true;
          else if (k === 'extra') s.extra = true;
          else if (k === 'field') s.field = unq(t[++j]);
          else if (k === 'channel') s.channel = t[++j] as Channel | '?';
          else if (k === 'aggregate') s.aggregate = t[++j] as Aggregate | '?';
          else if (k === 'bin') {
            const b = t[++j];
            s.bin = b === '?' ? '?' : b === 'true';
          } else fail(`unknown slot keyword ${k}`);
        }
        p.slots.push(s);
        break;
      }
      case 'hard':
        if (!(t[1] in HARD_CONSTRAINTS)) fail('unknown hard constraint');
        p.hard[t[1] as HardConstraint] = true;
        break;
      case 'soft':
        p.weights[t[1] as SoftConstraint] = Number(t[2]);
        break;
      case 'anchor':
        p.anchor ??= { slots: {} };
        if (t[1] === 'mark') p.anchor.mark = t[2] as Mark;
        else if (t[1] === 'slot')
          p.anchor.slots[t[2]] = {
            field: unq(t[3]),
            channel: t[4] as Channel,
            aggregate: t[5] as Aggregate,
            bin: t[6] === 'true',
          };
        else fail('bad anchor');
        break;
      case 'maxedits':
        p.maxEdits = Number(t[1]);
        break;
      case 'optimize':
        p.topK = Number(t[2]);
        break;
      default:
        fail('unknown statement');
    }
  });
  if (!p.marks.length) throw new ProgramError('program declares no marks');
  if (!p.channels.length) throw new ProgramError('program declares no channels');
  if (!p.slots.length) throw new ProgramError('program declares no slots');
  return p;
}

export function solutionFacts(mark: Mark, encs: Encoding[], v: Partial<Record<SoftConstraint, number>>, cost: number) {
  const lines = [`mark(${mark}).`];
  encs.forEach((e, i) => {
    const id = `e${i}`;
    lines.push(
      `encoding(${id}). field(${id},"${e.field}"). type(${id},${e.type}). channel(${id},${e.channel}).` +
        (e.aggregate !== 'none' ? ` aggregate(${id},${e.aggregate}).` : '') +
        (e.bin ? ` bin(${id}).` : ''),
    );
  });
  for (const [k, n] of Object.entries(v)) lines.push(`violation(${k},${n}).`);
  lines.push(`cost(${cost}).`);
  return lines.join('\n');
}

/** `[tool_3 execute]` — branch-and-bound enumeration of the k cheapest answer sets. */
export function solve(programText: string, idPrefix = 's'): Solution[] {
  const p = parseProgram(programText);
  const finfo = new Map(p.fields.map((f) => [f.name, f]));
  const cards: Record<string, number> = Object.fromEntries(p.fields.map((f) => [f.name, f.cardinality]));
  const fieldNames = [...p.fields.map((f) => f.name), '*'];
  const best: { cost: number; mark: Mark; encs: Encoding[]; v: Partial<Record<SoftConstraint, number>>; edits: number; key: string }[] = [];
  const worst = () => (best.length < p.topK ? Infinity : best[best.length - 1].cost);
  const seen = new Set<string>();

  const anchor = p.anchor;
  const slotEdits = (slot: Slot, e: Encoding | null) => {
    if (!anchor) return 0;
    const a = anchor.slots[slot.id];
    if (!a) return e ? 1 : 0;
    if (!e) return 1;
    return (+(a.field !== e.field) + +(a.channel !== e.channel) + +(a.aggregate !== e.aggregate) + +(a.bin !== e.bin));
  };

  function options(slot: Slot, used: Set<string>, usedCh: Set<Channel>, minFieldIdx: number): Encoding[] {
    const out: Encoding[] = [];
    const fields = slot.field === '?' ? fieldNames : [slot.field];
    for (const f of fields) {
      if (used.has(f)) continue;
      if (slot.extra && slot.field === '?' && fieldNames.indexOf(f) < minFieldIdx) continue; // symmetry breaking
      const info = finfo.get(f);
      if (!info && f !== '*') continue;
      const type: FieldType = f === '*' ? 'quantitative' : info!.type;
      const chans = slot.channel === '?' ? p.channels : [slot.channel];
      for (const c of chans) {
        if (usedCh.has(c)) continue;
        const aggs: Aggregate[] =
          slot.aggregate !== '?' ? [slot.aggregate] : f === '*' ? ['count'] : type === 'quantitative' ? ['none', 'mean', 'sum', 'median'] : ['none'];
        for (const a of aggs) {
          if (!AGGREGATES.includes(a)) continue;
          const bins: boolean[] = slot.bin !== '?' ? [slot.bin] : type === 'quantitative' && a === 'none' && f !== '*' ? [false, true] : [false];
          for (const b of bins) out.push({ field: f, type, channel: c, aggregate: a, bin: b });
        }
      }
    }
    return out;
  }

  function rec(mark: Mark, i: number, encs: Encoding[], extraCount: number, edits: number, emptyExtra: boolean, minIdx: number) {
    const v = staticViolations(mark, encs, cards, extraCount);
    if (anchor) v.anchor_edit = edits;
    const cost = weightedCost(v, p.weights);
    if (cost >= worst()) return; // bound
    if (edits > p.maxEdits) return;
    if (i === p.slots.length) {
      if (anchor && edits === 0) return;
      if (checkHard(mark, encs, cards, p.hard)) return;
      const key = mark + '|' + encs.map((e) => `${e.field}:${e.channel}:${e.aggregate}:${e.bin}`).sort().join(',');
      if (seen.has(key)) return;
      seen.add(key);
      if (anchor && edits === 0) return;
      best.push({ cost, mark, encs: [...encs], v: { ...v }, edits, key });
      best.sort((a, b) => a.cost - b.cost || a.key.localeCompare(b.key));
      if (best.length > p.topK) {
        seen.delete(best[best.length - 1].key);
        best.pop();
      }
      return;
    }
    const slot = p.slots[i];
    const used = new Set(encs.map((e) => e.field));
    const usedCh = new Set(encs.map((e) => e.channel));
    if (slot.optional) rec(mark, i + 1, encs, extraCount, edits + slotEdits(slot, null), slot.extra || emptyExtra, minIdx);
    if (slot.extra && emptyExtra) return; // once an extra slot is empty, later extra slots stay empty
    for (const e of options(slot, used, usedCh, slot.extra ? minIdx : 0)) {
      if (checkEncodingLocal(e, cards[e.field] ?? 0, p.hard)) continue;
      encs.push(e);
      rec(mark, i + 1, encs, extraCount + (slot.extra ? 1 : 0), edits + slotEdits(slot, e), emptyExtra, slot.extra ? fieldNames.indexOf(e.field) + 1 : minIdx);
      encs.pop();
    }
  }

  for (const m of p.marks) {
    const markEdit = anchor?.mark && anchor.mark !== m ? 1 : 0;
    rec(m, 0, [], 0, markEdit, false, 0);
  }

  const dataWeights: Partial<Weights> = {};
  for (const k of DATA_SOFT) if (p.weights[k] !== undefined) dataWeights[k] = p.weights[k];
  const weightFacts = Object.entries(dataWeights).map(([k, w]) => `soft_weight(${k},${w}).`).join('\n');
  return best.map((b, i) => ({
    id: `${idPrefix}${i + 1}`,
    mark: b.mark,
    encodings: b.encs,
    violations: b.v,
    staticCost: b.cost,
    dataWeights,
    facts: solutionFacts(b.mark, b.encs, b.v, b.cost) + (weightFacts ? '\n' + weightFacts : ''),
  }));
}
