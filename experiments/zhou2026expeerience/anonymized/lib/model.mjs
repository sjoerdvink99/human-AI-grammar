// The single model-provider function. Every [model …] step goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of callModel (keep the signature).
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} opts
 * @param {string} opts.system  system prompt for this operation
 * @param {string} opts.prompt  user prompt built from the preceding state
 * @param {object} opts.schema  JSON Schema of the expected output
 * @returns {Promise<object>} parsed structured output
 */
export async function callModel({ system, prompt, schema }) {
  if (process.env.MODEL_PROVIDER === 'mock') return mockModel({ prompt, schema });

  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--tools', '',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: process.env.TMPDIR || '/tmp' });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('Model returned non-JSON envelope'); }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output && typeof envelope.structured_output === 'object') return envelope.structured_output;
  return extractJson(envelope.result ?? '');
}

export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}

// Deterministic stand-in used by tests and by MODEL_PROVIDER=mock for offline demos.
function mockModel({ schema }) {
  const key = Object.keys(schema.properties)[0];
  const samples = {
    questions: ['Does daily screen time predict sleep quality in adolescents?', 'Is remote work associated with lower reported burnout?', 'Do green spaces near schools relate to attention scores?', 'Does caffeine intake after 3pm shorten sleep duration?', 'Is commute length related to job satisfaction?'],
    hypotheses: ['More screen time after 9pm predicts lower sleep quality scores.', 'Screen time is unrelated to sleep quality once bedtime is controlled.', 'The effect of screen time on sleep quality is stronger for younger adolescents.', 'Total screen time predicts later sleep onset.'],
    critique: 'Mock critique: the question is clear but should specify the population and how outcomes are measured.',
    review: 'Mock review: the code loads the data and runs a regression; consider checking assumptions and handling missing values.',
    variables: [
      { name: 'screen_time', role: 'independent', type: 'numeric', description: 'Minutes of screen use after 9pm', values: '0–300' },
      { name: 'sleep_quality', role: 'dependent', type: 'numeric', description: 'PSQI score', values: '0–21' },
      { name: 'age', role: 'control', type: 'numeric', description: 'Age in years', values: '12–18' },
    ],
    datasets: [
      { name: 'supports', scenario: 'Data consistent with the hypothesis', columns: ['screen_time', 'sleep_quality', 'age'], rows: [[120, 9, 14], [30, 4, 15], [200, 12, 13]] },
      { name: 'null', scenario: 'No relation', columns: ['screen_time', 'sleep_quality', 'age'], rows: [[120, 5, 14], [30, 6, 15], [200, 5, 13]] },
    ],
  };
  return { [key]: samples[key] };
}
