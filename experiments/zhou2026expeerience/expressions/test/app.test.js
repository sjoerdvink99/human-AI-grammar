import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MOCK_LLM = '1';
process.env.EXAMPLES_FILE = join(mkdtempSync(join(tmpdir(), 'sx-')), 'examples.json');

const { validateTableSchemas, validateSampleTables, validateTextList } = await import('../lib/validate.js');
const { extractJSON } = await import('../lib/llm.js');
const { composeWorkedExample } = await import('../lib/compose.js');
const { highlightSQL } = await import('../public/sql-highlight.js');
const { server } = await import('../server.js');

const schemas = [
  { name: 'teams', description: 'clubs', columns: [{ name: 'id', type: 'integer', key: 'PK' }, { name: 'name', type: 'VARCHAR(50)' }] },
  { name: 'players', description: '', columns: [{ name: 'id', type: 'INTEGER', key: 'PK' }, { name: 'team_id', type: 'INTEGER', key: 'FK', references: 'teams.id' }, { name: 'goals', type: 'INTEGER' }] },
];

test('table schemas are normalised and validated', () => {
  const s = validateTableSchemas({ tables: schemas });
  assert.equal(s[0].columns[0].type, 'INTEGER');
  assert.equal(s[0].columns[1].type, 'VARCHAR');
  assert.equal(s[1].columns[1].references, 'teams.id');
  assert.throws(() => validateTableSchemas({ tables: [{ name: 'bad name', columns: [{ name: 'a' }] }] }));
  assert.throws(() => validateTableSchemas({ tables: [] }));
});

test('sample tables must match schemas', () => {
  const s = validateTableSchemas(schemas);
  const ok = validateSampleTables({ tables: [
    { table: 'teams', rows: [[1, 'Ajax'], { id: '2', name: 'PSV' }] },
    { table: 'players', rows: [[1, 1, '3'], [2, 2, null]] },
  ] }, s);
  assert.deepEqual(ok[0].rows[1], [2, 'PSV']);
  assert.equal(ok[1].rows[0][2], 3);
  assert.throws(() => validateSampleTables({ tables: [{ table: 'teams', rows: [[1, 'A']] }] }, s), /players/);
  assert.throws(() => validateSampleTables({ tables: [{ table: 'teams', rows: [[1]] }, { table: 'players', rows: [[1, 1, 1]] }] }, s), /expected 2/);
});

test('text lists and JSON extraction', () => {
  assert.deepEqual(validateTextList({ candidates: [' a ', 'a', 'b'] }, 'candidates', 2), ['a', 'b']);
  assert.deepEqual(extractJSON('Here:\n```json\n{"x":[1]}\n```'), { x: [1] });
});

test('compose builds a worked example record', () => {
  const ex = composeWorkedExample({
    context: 'A league.', problem: 'Which team scored most? Show name.', schemas,
    sampleTables: [{ table: 'teams', rows: [[1, 'Ajax']] }, { table: 'players', rows: [[1, 1, 2]] }],
    sql: 'SELECT 1', steps: [{ title: 'Join', explanation: 'x', sql: '' }],
  });
  assert.equal(ex.title, 'Which team scored most?');
  assert.equal(ex.author, 'Anonymous');
  assert.throws(() => composeWorkedExample({ context: 'a', problem: 'b', schemas, sampleTables: [], sql: 'x', steps: [] }));
});

test('SQL highlighting escapes and marks keywords', () => {
  const h = highlightSQL("SELECT name FROM t WHERE x < 'a&b'");
  assert.match(h, /<span class="kw">SELECT<\/span>/);
  assert.match(h, /&lt;/);
  assert.match(h, /a&amp;b/);
});

test('API endpoints run every transformation (mock model)', async () => {
  globalThis.__mockLLM = ({ prompt }) => {
    if (prompt.includes('3 different real-world contexts')) return '{"candidates":["c1","c2","c3"]}';
    if (prompt.includes('data questions')) return '{"candidates":["p1","p2","p3"]}';
    if (prompt.includes('relational schema')) return JSON.stringify({ tables: schemas });
    if (prompt.includes('sample rows')) return '{"tables":[{"table":"teams","columns":["id","name"],"rows":[[1,"Ajax"]]},{"table":"players","columns":[],"rows":[[1,1,2]]}]}';
    if (prompt.includes('Sample data:')) return '{"feedback":"- uses data"}';
    return '{"feedback":"- ok"}';
  };
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.json());
  try {
    assert.deepEqual((await post('/api/context-candidates', { topics: 'football' })).context_candidates, ['c1', 'c2', 'c3']);
    assert.equal((await post('/api/context-feedback', { context: 'c1' })).context_feedback, '- ok');
    assert.equal((await post('/api/problem-candidates', { context: 'c1' })).problem_candidates.length, 3);
    const { table_schemas } = await post('/api/table-schemas', { context: 'c', problem: 'p' });
    const { sample_tables } = await post('/api/sample-tables', { context: 'c', problem: 'p', schemas: table_schemas });
    assert.equal(sample_tables[1].columns.length, 3);
    assert.equal((await post('/api/code-feedback', { context: 'c', problem: 'p', schemas: table_schemas, sampleTables: sample_tables, sql: 'SELECT 1' })).code_feedback, '- uses data');
    assert.equal((await post('/api/code-feedback-again', { context: 'c', problem: 'p', sql: 'SELECT 1' })).code_feedback, '- ok');
    const { worked_example } = await post('/api/examples', { context: 'c', problem: 'p', schemas: table_schemas, sampleTables: sample_tables, sql: 'SELECT 1', steps: [{ title: 't' }], author: 'Ann' });
    const list = await fetch(base + '/api/examples').then((r) => r.json());
    assert.equal(list.peer_examples[0].id, worked_example.id);
    const bad = await fetch(base + '/api/context-candidates', { method: 'POST', body: '{}' });
    assert.equal(bad.status, 400);
  } finally { server.close(); }
});
