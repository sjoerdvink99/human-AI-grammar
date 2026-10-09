// tool_3 translate: r6 chart program -> r7 explanation. Reads the code itself (not r4), one
// sentence per meaningful statement, each tagged with what it refers to so tool_1 can
// later match a sentence to regions of the chart.
import type { Channel, ChartCode, Explanation, Sentence, StageName } from '../types';

const CHANNEL_WORD: Record<Channel, string> = {
  x: 'horizontal position (x)',
  y: 'vertical position (y)',
  color: 'color',
  size: 'size',
};
const isChannel = (s: string): s is Channel => ['x', 'y', 'color', 'size'].includes(s);
const q = (s: string) => `“${s}”`;
const fmt = (v: unknown) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v));
const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

export function explainCode(code: ChartCode): Explanation {
  const sentences: Sentence[] = [];
  const add = (stage: StageName, text: string, target: Sentence['target']) =>
    sentences.push({ id: `${stage}-${sentences.length}`, stage, text, target });
  const get = (name: StageName) => code.stages.find((s) => s.name === name)?.code ?? '';
  const marksCode = get('marks');
  const fieldOf = (scale: string) => marksCode.match(new RegExp(`\\b${scale}\\(d\\[("[^"]*")\\]\\)`))?.[1];
  const markWord = /append\("rect"/.test(marksCode) ? 'bar' : /append\("circle"/.test(marksCode) ? 'dot' : 'line';

  // setup
  const canvas = get('setup').match(/createSvg\((\d+(?:\.\d+)?), (\d+(?:\.\d+)?)\)/);
  if (canvas) add('setup', `Creates an empty ${canvas[1]} × ${canvas[2]} px SVG canvas.`, { kind: 'canvas' });

  // data
  const dataFields = [...get('data').matchAll(/^\s*("[^"]*"): (\+?)row/gm)].map((m) => ({ name: JSON.parse(m[1]) as string, numeric: m[2] === '+' }));
  if (dataFields.length) {
    const numeric = dataFields.filter((f) => f.numeric).map((f) => q(f.name));
    add('data', `Reads every dataset row and keeps the fields ${list(dataFields.map((f) => q(f.name)))}${numeric.length ? `, converting ${list(numeric)} to numbers` : ''}.`, { kind: 'marks' });
  }

  // scales
  for (const line of get('scales').split('\n')) {
    const m = line.match(/^const (\w+) = (?:scale(\w+)\((.*)\)|(.*));$/);
    if (!m || !isChannel(m[1])) continue;
    const channel = m[1];
    const word = CHANNEL_WORD[channel];
    if (!m[2]) {
      const value = JSON.parse(m[4]);
      if (channel === 'size' && markWord === 'bar') continue; // bars take their size from the band, not this constant
      const text = channel === 'color' ? `Every ${markWord} uses the same color ${value}.`
        : channel === 'size' ? (markWord === 'line' ? `The line is drawn ${value} px wide.` : `Every ${markWord} has the same ${markWord === 'dot' ? 'radius' : 'size'}, ${value} px.`)
          : `The ${word} is fixed at ${value} px.`;
      add('scales', text, { kind: 'channel', channel });
      continue;
    }
    const kind = m[2];
    const args = JSON.parse(`[${m[3]}]`) as unknown[];
    const fieldJson = fieldOf(channel);
    const field = fieldJson ? JSON.parse(fieldJson) as string : channel;
    const [domain, range] = args as [unknown[], unknown[]];
    if (kind === 'Band') {
      add('scales', `The ${word} uses a band scale: each of the ${domain.length} values of ${q(field)} gets its own ${fmt(args[2])} px-wide band between ${fmt(range[0])} and ${fmt(range[1])} px.`, { kind: 'channel', channel });
    } else if (kind === 'Point') {
      add('scales', `The ${word} spreads the ${domain.length} values of ${q(field)} evenly from ${fmt(range[0])} to ${fmt(range[1])} px.`, { kind: 'channel', channel });
    } else if (kind === 'Ordinal') {
      add('scales', `The ${word} encodes ${q(field)} with ${domain.length} distinct colors.`, { kind: 'channel', channel });
      domain.forEach((v, i) => add('scales', `${q(String(v))} is drawn in ${String(range[i % range.length])}.`, { kind: 'value', field, value: String(v) }));
    } else {
      const how = kind === 'Sqrt' ? 'with a square-root scale (so area grows with the value)' : kind === 'Log' ? 'on a logarithmic scale' : kind === 'Time' ? 'along a time scale' : 'linearly';
      const dir = channel === 'y' ? (Number(range[1]) < Number(range[0]) ? ', larger values higher up' : ', larger values lower down') : '';
      add('scales', `The ${word} maps ${q(field)} ${how} from ${fmt(domain[0])}–${fmt(domain[1])} to ${fmt(range[0])}–${fmt(range[1])} px${dir}.`, { kind: 'channel', channel });
    }
  }

  // axes
  for (const m of get('axes').matchAll(/axis(Bottom|Left)\((\w+), ([-\d.]+)\)/g)) {
    if (m[1] === 'Bottom') add('axes', `Draws the x axis along the bottom at y = ${m[3]} px, with tick labels from the ${m[2]} scale.`, { kind: 'axis', axis: 'x' });
    else add('axes', `Draws the y axis on the left at x = ${m[3]} px, with tick labels from the ${m[2]} scale.`, { kind: 'axis', axis: 'y' });
  }

  // marks
  if (markWord === 'line') {
    add('marks', 'Connects one point per row into a single line path, in dataset order.', { kind: 'marks' });
  } else {
    add('marks', `Draws one ${markWord} (${markWord === 'bar' ? 'rect' : 'circle'}) for every row of the data.`, { kind: 'marks' });
  }
  for (const m of marksCode.matchAll(/^\s*(?:"?([\w-]+)"?): (.+?),?$/gm)) {
    const attr = m[1], expr = m[2];
    const used = expr.match(/\b(x|y|color|size)\(d\["([^"]*)"\]\)/);
    const ch = (used?.[1] ?? (isChannel(expr.trim()) ? expr.trim() : undefined)) as Channel | undefined;
    if (!ch) continue;
    const via = used ? `comes from its ${q(used[2])} value through the ${ch} scale` : `is the constant ${ch}`;
    const what: Record<string, string> = {
      x: 'left edge', y: 'top edge', width: 'width', height: 'height', cx: 'horizontal center', cy: 'vertical center', r: 'radius', fill: 'fill color', stroke: 'stroke color', 'stroke-width': 'stroke width',
    };
    if (!what[attr]) continue;
    const subject = markWord === 'line' ? 'The line’s' : `Each ${markWord}’s`;
    add('marks', `${subject} ${what[attr]} ${via}.`, { kind: 'channel', channel: ch });
  }
  // the line's vertices
  const pts = marksCode.match(/\[(x\(d\["([^"]*)"\]\)|x), (y\(d\["([^"]*)"\]\)|y)\]/);
  if (pts) add('marks', `Each vertex is placed at (${pts[2] ? q(pts[2]) : 'constant x'}, ${pts[4] ? q(pts[4]) : 'constant y'}).`, { kind: 'marks' });

  return { sentences };
}
