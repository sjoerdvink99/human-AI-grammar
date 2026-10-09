// The single model function. Every [model …] step in the design goes through callModel().
// Swap providers with MODEL_PROVIDER (claude-cli | mock).
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{system: string, prompt: string, schema: object, operation: string}} req
 * @returns {Promise<object>} parsed structured output matching `schema`
 */
export async function callModel(req) {
  const provider = process.env.MODEL_PROVIDER || 'claude-cli';
  if (provider === 'mock') return mockProvider(req);
  if (provider === 'claude-cli') return claudeCliProvider(req);
  throw new Error(`Unknown MODEL_PROVIDER: ${provider}`);
}

function claudeCliProvider({ system, prompt, schema }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
    '--tools', '',
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`claude CLI exited ${code}: ${err || out}`.slice(0, 500)));
      }
      if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result || parsed.subtype}`));
      if (parsed.structured_output) return resolve(parsed.structured_output);
      try {
        resolve(JSON.parse(extractJson(parsed.result)));
      } catch {
        reject(new Error('Model did not return valid JSON'));
      }
    });
    child.stdin.end(prompt);
  });
}

function extractJson(text = '') {
  const m = text.match(/\{[\s\S]*\}/);
  return m ? m[0] : text;
}

// Deterministic stand-in used by tests and offline demos.
function mockProvider({ operation, prompt }) {
  switch (operation) {
    case 'generateContextCandidates':
      return {
        candidates: [
          'A neighbourhood library tracks members, books and loans.',
          'A food truck festival records vendors, menu items and orders.',
          'A university clinic schedules students, nurses and appointments.',
        ],
      };
    case 'evaluateContext':
      return {
        clarity: 'The scenario is easy to follow.',
        appropriateness: 'Fits the requested topics.',
        completeness: 'Mention what data is recorded about each entity.',
        suggestions: ['Name the entities explicitly.', 'Add one realistic constraint.'],
      };
    case 'generateProblemCandidates':
      return {
        candidates: [
          'List every member with the number of books they currently have on loan.',
          'Find the books that have never been borrowed.',
          'Show the three most borrowed books in 2025.',
        ],
      };
    case 'generateTableSchemas':
      return {
        tables: [
          { name: 'members', columns: [{ name: 'member_id', type: 'INTEGER', constraint: 'PRIMARY KEY' }, { name: 'name', type: 'TEXT', constraint: 'NOT NULL' }] },
          { name: 'loans', columns: [{ name: 'loan_id', type: 'INTEGER', constraint: 'PRIMARY KEY' }, { name: 'member_id', type: 'INTEGER', constraint: 'REFERENCES members(member_id)' }, { name: 'returned', type: 'BOOLEAN', constraint: '' }] },
        ],
      };
    case 'generateSampleTables': {
      const schemas = JSON.parse(prompt.split('TABLE SCHEMAS (JSON):\n')[1].split('\n\n')[0]);
      return {
        tables: schemas.map((t) => ({
          table: t.name,
          columns: t.columns.map((c) => c.name),
          rows: [1, 2, 3].map((i) => t.columns.map((c) => (/INT|NUM|DEC|REAL/i.test(c.type) ? String(i) : `${c.name}_${i}`))),
        })),
      };
    }
    case 'evaluateSql':
      return {
        verdict: prompt.includes('GROUP BY') ? 'accepted' : 'needs_revision',
        correctness: 'The join condition is correct.',
        logic: 'Count only loans that are not returned.',
        structure: 'Consider aliasing tables.',
        issues: prompt.includes('GROUP BY') ? [] : ['Aggregate without GROUP BY.'],
      };
    default:
      throw new Error(`mock: unknown operation ${operation}`);
  }
}
