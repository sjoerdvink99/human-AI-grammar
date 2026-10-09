import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCsv } from './csv';
import { extract } from './extract';
import { generateCode } from './generate';
import { explainCode } from './translate';
import { executeForMarks, executeUntil } from './execute';
import { evaluateFidelity } from './evaluate';
import { matchSentence } from './match';
import type { EncodingHint } from '../types';

const dir = join(__dirname, '../../public/samples');
const samples = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')) as { id: string; hints: EncodingHint[] }[];

describe.each(samples)('sample $id', ({ id, hints }) => {
  const svg = readFileSync(join(dir, `${id}.svg`), 'utf8');
  const dataset = parseCsv(readFileSync(join(dir, `${id}.csv`), 'utf8'));

  it('runs the full pipeline and reproduces the chart', () => {
    const { encodings, marks, warnings } = extract(svg, dataset, hints);
    expect(warnings).toEqual([]);
    expect(marks.length).toBe(dataset.rows.length);
    for (const row of encodings.rows.filter((r) => r.fit !== null)) expect(row.fit!).toBeGreaterThan(0.999);
    const code = generateCode(encodings);
    const explanation = explainCode(code);
    expect(explanation.sentences.length).toBeGreaterThan(4);
    for (const s of explanation.sentences) {
      const regions = matchSentence(s, marks, encodings, () => ({ x: 0, y: 0, width: 10, height: 10 }));
      expect(regions.length).toBeGreaterThan(0);
    }
    for (const stage of ['setup', 'data', 'scales', 'axes', 'marks'] as const) {
      const rec = executeUntil(code, dataset.rows, stage);
      expect(rec.error).toBeUndefined();
      expect(rec.ok).toBe(true);
    }
    for (const source of ['dataset', 'recovered'] as const) {
      const out = executeForMarks(code, source, dataset.rows, marks);
      expect(out.marks.length).toBe(marks.length);
      const report = evaluateFidelity(svg, out.marks);
      expect(report.details).toEqual([]);
      expect(report.verdict).toBe('match');
    }
  });
});

describe('modify encodings', () => {
  it('changing a scale range yields a partial match', () => {
    const svg = readFileSync(join(dir, 'fruit-sales.svg'), 'utf8');
    const dataset = parseCsv(readFileSync(join(dir, 'fruit-sales.csv'), 'utf8'));
    const { encodings } = extract(svg, dataset, samples[0].hints);
    const y = encodings.rows.find((r) => r.channel === 'y')!;
    y.domain = [0, 200];
    const code = generateCode(encodings);
    const out = executeForMarks(code, 'dataset', dataset.rows, []);
    expect(evaluateFidelity(svg, out.marks).verdict).not.toBe('match');
  });
});
