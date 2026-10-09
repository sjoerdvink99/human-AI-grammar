// End-to-end walk through all ten processes over HTTP with the mock model.
process.env.MOCK_MODEL = '1';
process.env.NO_PERSIST = '1';
process.env.SESSION_FILE = '/nonexistent/session.json';
import test from 'node:test';
import assert from 'node:assert/strict';

const { createApp } = await import('../server/index.js');

test('all processes are reachable', async () => {
  const server = createApp().listen(0);
  const base = `http://localhost:${server.address().port}`;
  const call = async (method, url, body) => {
    const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const d = url.endsWith('.csv') ? await r.text() : await r.json();
    assert.ok(r.ok, JSON.stringify(d));
    return d;
  };
  try {
    let s = await call('POST', '/api/data', { sample: true });
    assert.equal(s.outputs.length, 12);
    // P2: select + evaluate loop
    for (let i = 0; i < 6; i++) {
      const { output } = await call('GET', '/api/grading/next');
      s = await call('POST', '/api/grades', { outputId: output.id, grade: i % 2 ? 'bad' : 'good' });
    }
    assert.equal(s.grades.length, 6);
    // P1: generate suggestions, then human modify -> r4_2
    s = await call('POST', '/api/criteria/generate');
    assert.equal(s.criteriaSuggestions.length, 2);
    // P3: human specify adds one of their own
    s = await call('PUT', '/api/criteria', { criteria: [...s.criteriaSuggestions, { name: 'No PII', description: 'No phone numbers', implementation: 'code' }], clearSuggestions: true });
    assert.equal(s.criteria.length, 3);
    // P4 and P5
    s = await call('POST', '/api/candidates/code', {});
    assert.ok(s.candidates.filter((k) => k.kind === 'code').length >= 4);
    s = await call('POST', '/api/candidates/llm', {});
    assert.ok(s.candidates.some((k) => k.kind === 'llm'));
    // P6: metrics and suggested output; grading it closes the loop
    assert.ok(Object.keys(s.evaluation.alignment).length >= 6);
    assert.ok(s.suggestedOutputId);
    s = await call('POST', '/api/grades', { outputId: s.suggestedOutputId, grade: 'bad' });
    assert.equal(s.grades.length, 7);
    // P7 + P8
    s = await call('POST', '/api/selection', { threshold: 1 });
    assert.equal(s.selected.length, 3);
    assert.match(s.report.chart, /<svg/);
    // P9
    s = await call('POST', '/api/run', { scope: 'all' });
    assert.equal(s.resultsTable.rows.length, 12);
    assert.match(await call('GET', '/api/run.csv'), /output_id/);
    // P10: revise criteria -> r4_3 with history kept
    s = await call('PUT', '/api/criteria', { criteria: s.criteria.slice(0, 2), label: 'revised' });
    assert.equal(s.criteriaVersion, 2);
    assert.equal(s.criteriaHistory.length, 1);
  } finally {
    server.close();
  }
});
