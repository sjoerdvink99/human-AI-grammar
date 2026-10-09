// [tool compose]: (r3_2)+(r6_2)+(r7_2)*+(r8_1)*+(r9_2)+(r11_1)* -> (r12_1: artifact record)
// Deterministic: same inputs give the same plan (apart from id/createdAt supplied by the caller).
import { validateVariables, ValidationError } from './ops.mjs';

export function validateSteps(steps, code) {
  if (!Array.isArray(steps) || !steps.length) throw new ValidationError('Decompose the code into at least one step');
  const lines = code.split('\n');
  return steps
    .map((s, i) => {
      const start = Number(s.startLine), end = Number(s.endLine);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > lines.length) {
        throw new ValidationError(`Step ${i + 1} has an invalid line range`);
      }
      const title = String(s.title ?? '').trim();
      if (!title) throw new ValidationError(`Step ${i + 1} needs a title`);
      return { title, purpose: String(s.purpose ?? '').trim(), startLine: start, endLine: end, code: lines.slice(start - 1, end).join('\n') };
    })
    .sort((a, b) => a.startLine - b.startLine);
}

export function composePlan({ r3, r6, r7, r8, r9, r11 }, { id, createdAt } = {}) {
  for (const [k, v] of Object.entries({ 'Research question': r3, Hypothesis: r6, 'Analysis code': r9 })) {
    if (typeof v !== 'string' || !v.trim()) throw new ValidationError(`${k} is required`);
  }
  const variables = validateVariables(r7);
  const steps = validateSteps(r11, r9);
  const datasets = (Array.isArray(r8) ? r8 : []).map(d => ({
    name: d.name, scenario: d.scenario, columns: d.columns, rowCount: d.rows.length, rows: d.rows,
  }));
  const covered = new Set(steps.flatMap(s => Array.from({ length: s.endLine - s.startLine + 1 }, (_, i) => s.startLine + i)));
  const totalLines = r9.split('\n').length;
  return {
    id: id ?? null,
    createdAt: createdAt ?? null,
    title: r3.trim().replace(/\?$/, '').slice(0, 90),
    researchQuestion: r3.trim(),
    hypothesis: r6.trim(),
    variables: {
      independent: variables.filter(v => v.role === 'independent').map(v => v.name),
      dependent: variables.filter(v => v.role === 'dependent').map(v => v.name),
      other: variables.filter(v => !['independent', 'dependent'].includes(v.role)).map(v => v.name),
      definitions: variables,
    },
    datasets,
    analysisSteps: steps.map((s, i) => ({ order: i + 1, ...s })),
    code: r9,
    codeCoverage: { linesInSteps: covered.size, totalLines },
  };
}

export function planToMarkdown(p) {
  const lines = [
    `# ${p.title}`, '', `**Research question.** ${p.researchQuestion}`, '', `**Hypothesis.** ${p.hypothesis}`, '',
    '## Variables', '', '| name | role | type | description | values |', '| --- | --- | --- | --- | --- |',
    ...p.variables.definitions.map(v => `| ${v.name} | ${v.role} | ${v.type} | ${v.description} | ${v.values} |`), '',
    '## Mock datasets', '', ...p.datasets.map(d => `- **${d.name}** — ${d.scenario} (${d.rowCount} rows)`), '',
    '## Analysis steps', '',
    ...p.analysisSteps.flatMap(s => [`### ${s.order}. ${s.title}`, '', s.purpose, '', '```python', s.code, '```', '']),
  ];
  return lines.join('\n');
}
