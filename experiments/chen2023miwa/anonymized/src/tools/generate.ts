// tool_2 generate: r4 encoding table -> r6 chart program (deterministic template generator).
import type { Channel, ChartCode, EncodingRow, EncodingTable } from '../types';

const J = (v: unknown) => JSON.stringify(v);

function scaleLine(row: EncodingRow): string {
  const name = row.channel;
  const nums = row.range.map(Number);
  switch (row.scale) {
    case 'band': return `const ${name} = scaleBand(${J(row.domain)}, ${J(nums)}, ${row.bandwidth ?? 0});`;
    case 'point': return `const ${name} = scalePoint(${J(row.domain)}, ${J(nums)});`;
    case 'linear': return `const ${name} = scaleLinear(${J(row.domain.map(Number))}, ${J(nums)});`;
    case 'sqrt': return `const ${name} = scaleSqrt(${J(row.domain.map(Number))}, ${J(nums)});`;
    case 'log': return `const ${name} = scaleLog(${J(row.domain.map(Number))}, ${J(nums)});`;
    case 'time': return `const ${name} = scaleTime(${J(row.domain)}, ${J(nums)});`;
    case 'ordinal': return `const ${name} = scaleOrdinal(${J(row.domain)}, ${J(row.range.map(String))});`;
    case 'constant': return `const ${name} = ${J(name === 'color' ? String(row.range[0] ?? '#000') : Number(row.range[0] ?? 0))};`;
  }
}

/** Pixel extent covered by a positional scale's range (numbers). */
function extent(row: EncodingRow): [number, number] {
  const r = row.range.map(Number);
  if (row.scale === 'constant') return [r[0], r[0]];
  return [Math.min(...r), Math.max(...r)];
}

/** Outer edge of a band scale (one gap before the first band / after the last). */
function bandEdge(row: EncodingRow, side: 'start' | 'end'): number {
  const [r0, r1] = row.range.map(Number);
  const step = (r1 - r0) / Math.max(1, row.domain.length);
  const gap = step - (row.bandwidth ?? 0);
  return Math.round((side === 'start' ? r0 - gap : r1) * 100) / 100;
}

export function generateCode(enc: EncodingTable): ChartCode {
  const row = (c: Channel) => enc.rows.find((r) => r.channel === c)!;
  const acc = (c: Channel) => {
    const r = row(c);
    return r.scale === 'constant' ? c : `${c}(d[${J(r.field)}])`;
  };

  const setup = `const svg = createSvg(${enc.width}, ${enc.height});`;

  const fields = enc.rows.filter((r) => r.field);
  const uniqueFields = Array.from(new Map(fields.map((r) => [r.field, r])).values());
  const data = [
    'const data = input.rows.map((row) => ({',
    ...uniqueFields.map((r) => `  ${J(r.field)}: ${r.type === 'quantitative' ? '+' : ''}row[${J(r.field)}],`),
    '}));',
  ].join('\n');

  const scales = enc.rows.map(scaleLine).join('\n');

  // Axes: draw an axis for every positional channel that has a scale.
  const axes: string[] = [];
  const x = row('x'), y = row('y');
  const positional = (r: EncodingRow) => r.scale !== 'constant' && r.scale !== 'ordinal';
  if (positional(x)) {
    const at = positional(y) ? (y.scale === 'band' ? bandEdge(y, 'end') : extent(y)[1]) : enc.height - 30;
    axes.push(`svg.append(axisBottom(x, ${at}));`);
  }
  if (positional(y)) {
    const at = positional(x) ? (x.scale === 'band' ? bandEdge(x, 'start') : extent(x)[0]) : 40;
    axes.push(`svg.append(axisLeft(y, ${at}));`);
  }
  if (!axes.length) axes.push('// no positional scales, so no axes');

  let marks: string;
  if (enc.mark === 'bar') {
    const horizontal = enc.orientation === 'horizontal';
    const len = horizontal ? x : y;
    const pos = horizontal ? y : x;
    const base = len.scale === 'constant' ? '0' : `${len.channel}(${J(Number(len.domain[0] ?? 0))})`;
    const thick = pos.scale === 'band' ? `${pos.channel}.bandwidth()` : String(pos.bandwidth ?? 8);
    const posAttr = horizontal ? 'y' : 'x';
    const posExpr = pos.scale === 'band' ? acc(pos.channel) : `${acc(pos.channel)} - ${thick} / 2`;
    const lines = horizontal
      ? [`x: ${base},`, `y: ${posExpr},`, `width: ${acc('x')} - ${base},`, `height: ${thick},`]
      : [`${posAttr}: ${posExpr},`, `y: ${acc('y')},`, `width: ${thick},`, `height: ${base} - ${acc('y')},`];
    marks = [
      'const marks = svg.group("marks");',
      'for (const d of data) {',
      '  marks.append("rect", {',
      ...lines.map((l) => `    ${l}`),
      `    fill: ${acc('color')},`,
      '  });',
      '}',
    ].join('\n');
  } else if (enc.mark === 'point') {
    marks = [
      'const marks = svg.group("marks");',
      'for (const d of data) {',
      '  marks.append("circle", {',
      `    cx: ${acc('x')},`,
      `    cy: ${acc('y')},`,
      `    r: ${acc('size')},`,
      `    fill: ${acc('color')},`,
      '  });',
      '}',
    ].join('\n');
  } else {
    marks = [
      'const marks = svg.group("marks");',
      `const points = data.map((d) => [${acc('x')}, ${acc('y')}]);`,
      'marks.append("path", {',
      '  d: "M" + points.join("L"),',
      '  fill: "none",',
      `  stroke: ${row('color').scale === 'constant' ? 'color' : 'color(data[0][' + J(row('color').field) + '])'},`,
      `  "stroke-width": ${row('size').scale === 'constant' ? 'size' : 2},`,
      '});',
    ].join('\n');
  }

  return {
    stages: [
      { name: 'setup', code: setup },
      { name: 'data', code: data },
      { name: 'scales', code: scales },
      { name: 'axes', code: axes.join('\n') },
      { name: 'marks', code: marks },
    ],
  };
}

export function codeToText(code: ChartCode): string {
  return code.stages.map((s) => `// @stage ${s.name}\n${s.code}`).join('\n\n');
}
