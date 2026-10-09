// All model steps. Every model call goes through callModel(), the single swap point
// for the provider. The default provider runs the local Claude Code CLI:
//   claude -p <prompt> --output-format json      (with CLAUDECODE removed from the env)
const { spawn } = require('child_process');
const os = require('os');

const MODEL_TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

function claudeCliProvider(prompt) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', prompt, '--output-format', 'json'];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, MODEL_TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch { return reject(new Error(`claude CLI returned non-JSON (exit ${code}): ${(err || out).slice(0, 400)}`)); }
      if (parsed.is_error || typeof parsed.result !== 'string') return reject(new Error(`claude CLI error: ${String(parsed.result || err).slice(0, 400)}`));
      resolve(parsed.result);
    });
  });
}

let provider = claudeCliProvider;
/** Swap the provider, e.g. for tests or another API. provider(prompt) -> Promise<string> */
function setProvider(fn) { provider = fn || claudeCliProvider; }

/**
 * The one function every model step uses. Sends a prompt and returns parsed JSON,
 * validated by `validate` (which throws on bad output). Retries once on invalid output.
 */
async function callModel({ role, prompt, validate }) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${lastErr.message}). Reply again with ONLY the JSON object.`;
    const text = await provider(p, { role });
    try {
      const json = extractJson(text);
      return validate ? validate(json) : json;
    } catch (e) { lastErr = e; }
  }
  throw new Error(`${role}: invalid model output: ${lastErr.message}`);
}

function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const a = body.indexOf('{');
  const b = body.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('no JSON object found');
  return JSON.parse(body.slice(a, b + 1));
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

// ---------------------------------------------------------------------------
// model_1 train: (labelled reviews x prediction patterns) -> linear_weights
// The model sees, per code, which patterns fire on which labelled reviews, and returns a
// bias and one weight per pattern for a logistic-linear classifier.
// ---------------------------------------------------------------------------
async function model1Train({ codes, patterns, matrix }) {
  // matrix: { [codeId]: { pos: [[patternId...]...], neg: [[...]...] } }, one row per labelled review,
  // listing that code's prediction patterns that fire on the review
  const codesWithPatterns = codes.filter((c) => patterns.some((p) => p.codeId === c.id));
  if (!codesWithPatterns.length) return { provider: 'none', codes: {} };
  if (process.env.MODEL1_PROVIDER === 'local') return localLogistic({ codes: codesWithPatterns, patterns, matrix });

  const spec = codesWithPatterns.map((c) => {
    const ps = patterns.filter((p) => p.codeId === c.id);
    const m = matrix[c.id];
    const rows = [
      ...m.pos.map((fired) => `+ ${fired.join(' ') || '(none)'}`),
      ...m.neg.map((fired) => `- ${fired.join(' ') || '(none)'}`),
    ];
    return `CODE ${c.id} "${c.name}"\nPATTERNS:\n${ps.map((p) => `  ${p.id}: ${p.pattern}`).join('\n')}\nLABELLED REVIEWS (+ = has code, - = does not; listed ids = patterns that fire):\n${rows.map((r) => '  ' + r).join('\n')}`;
  }).join('\n\n');

  const prompt = `You are model_1, a linear classifier being trained. For each code below, fit a logistic-linear model
P(code | review) = sigmoid(bias + sum of weights of the patterns that fire on the review)
to the labelled reviews, as a careful logistic regression with mild L2 regularisation would.
Patterns that fire mostly on "+" reviews get positive weights, patterns that fire on "-" reviews get lower or negative weights;
the bias should make reviews with no firing pattern unlikely unless many "+" reviews have no firing pattern.
Weights and bias must be numbers between -8 and 8.

${spec}

Reply with ONLY a JSON object of the form
{"codes": {"<codeId>": {"bias": number, "weights": {"<patternId>": number, ...}}, ...}}`;

  try {
    const res = await callModel({
      role: 'model_1 train', prompt,
      validate: (j) => {
        if (!j || typeof j.codes !== 'object') throw new Error('missing "codes"');
        const out = {};
        for (const c of codesWithPatterns) {
          const e = j.codes[c.id];
          if (!e || !isNum(e.bias)) throw new Error(`missing bias for ${c.id}`);
          const weights = {};
          for (const p of patterns.filter((q) => q.codeId === c.id)) {
            const w = e.weights && e.weights[p.id];
            weights[p.id] = isNum(w) ? clamp(w, -8, 8) : 0;
          }
          out[c.id] = { bias: clamp(e.bias, -8, 8), weights };
        }
        return out;
      },
    });
    return { provider: 'claude-cli', codes: res };
  } catch (e) {
    const local = localLogistic({ codes: codesWithPatterns, patterns, matrix });
    return { ...local, provider: 'local-fallback', warning: String(e.message || e) };
  }
}

/** Local logistic regression (used only when MODEL1_PROVIDER=local or the CLI fails). */
function localLogistic({ codes, patterns, matrix }) {
  const out = {};
  for (const c of codes) {
    const ids = patterns.filter((p) => p.codeId === c.id).map((p) => p.id);
    const X = [...matrix[c.id].pos.map((f) => [f, 1]), ...matrix[c.id].neg.map((f) => [f, 0])];
    let b = 0;
    const w = Object.fromEntries(ids.map((id) => [id, 0]));
    for (let it = 0; it < 400; it++) {
      let gb = 0;
      const gw = Object.fromEntries(ids.map((id) => [id, 0]));
      for (const [fired, y] of X) {
        const d = sigmoid(b + fired.reduce((s, id) => s + (w[id] || 0), 0)) - y;
        gb += d;
        for (const id of fired) if (id in gw) gw[id] += d;
      }
      const n = Math.max(1, X.length);
      b -= (0.5 * gb) / n;
      for (const id of ids) w[id] -= 0.5 * (gw[id] / n + 0.01 * w[id]);
    }
    out[c.id] = { bias: clamp(b, -8, 8), weights: Object.fromEntries(ids.map((id) => [id, clamp(w[id], -8, 8)])) };
  }
  return { provider: 'local', codes: out };
}

/**
 * model_1 assign: (reviews, prediction patterns, linear_weights) -> code_predictions*
 * Inference of the linear model = applying its weights to the pattern firings.
 */
function model1Assign({ reviews, codes, patterns, firings, weights }) {
  const out = [];
  for (const r of reviews) {
    const fired = firings.get(r.id) || new Set();
    for (const c of codes) {
      const wc = weights.codes[c.id];
      if (!wc) continue;
      const matched = patterns.filter((p) => p.codeId === c.id && fired.has(p.id)).map((p) => p.id);
      const z = wc.bias + matched.reduce((s, id) => s + (wc.weights[id] || 0), 0);
      out.push({ reviewId: r.id, codeId: c.id, codeName: c.name, score: Math.round(sigmoid(z) * 1000) / 1000, matchedPatternIds: matched });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// model_2 translate: reviews + semantic_group_mode -> review_embeddings*
// The model defines named semantic axes for the chosen mode and places each review on them.
// ---------------------------------------------------------------------------
const SEMANTIC_MODES = {
  topic: 'what the review is about (product features, service, delivery, price, ...)',
  sentiment: 'the polarity and intensity of the opinion expressed',
  emotion: 'the emotions the reviewer expresses (anger, joy, disappointment, trust, ...)',
  intent: 'what the reviewer wants or does (complain, recommend, ask for refund, warn others, ...)',
};
const N_AXES = 8;

async function model2Translate({ reviews, mode }) {
  if (!SEMANTIC_MODES[mode]) throw new Error(`Unknown semantic group mode "${mode}"`);
  const chunks = [];
  for (let i = 0; i < reviews.length; i += 60) chunks.push(reviews.slice(i, i + 60));
  let axes = null;
  const vectors = {};
  for (const chunk of chunks) {
    const axesLine = axes
      ? `Use exactly these ${N_AXES} axes, in this order: ${JSON.stringify(axes)}.`
      : `First choose ${N_AXES} distinct, short axis names (1-3 words) that together capture ${SEMANTIC_MODES[mode]} across these reviews.`;
    const prompt = `You are model_2, an embedding model. Translate each review into a numeric vector with ${N_AXES} dimensions.
Mode: ${mode} — ${SEMANTIC_MODES[mode]}.
${axesLine}
For every review, give a score between 0 and 1 for each axis (how strongly the review expresses it).

REVIEWS:
${chunk.map((r) => `[${r.id}] ${r.text.replace(/\s+/g, ' ').slice(0, 600)}`).join('\n')}

Reply with ONLY a JSON object: {"axes": [${N_AXES} strings], "vectors": {"<reviewId>": [${N_AXES} numbers], ...}} covering every review id.`;
    const res = await callModel({
      role: 'model_2 translate', prompt,
      validate: (j) => {
        if (!Array.isArray(j.axes) || j.axes.length !== N_AXES) throw new Error(`axes must have ${N_AXES} names`);
        if (!j.vectors || typeof j.vectors !== 'object') throw new Error('missing vectors');
        const missing = chunk.filter((r) => !Array.isArray(j.vectors[r.id]));
        if (missing.length > chunk.length * 0.1) throw new Error(`vectors missing for ${missing.length} reviews`);
        return j;
      },
    });
    axes = axes || res.axes.map(String);
    for (const r of chunk) {
      const v = res.vectors[r.id];
      vectors[r.id] = Array.from({ length: N_AXES }, (_, k) => (Array.isArray(v) && isNum(v[k]) ? clamp(v[k], 0, 1) : 0));
    }
  }
  return { mode, axes, embeddings: reviews.map((r) => ({ reviewId: r.id, vector: vectors[r.id] })) };
}

// ---------------------------------------------------------------------------
// model_3 assign: reviews + annotations + prediction_group_mode -> prediction_groups*
// ---------------------------------------------------------------------------
const PREDICTION_MODES = {
  likely_code: 'Assign every unlabelled review to the existing code (from the labelled examples) it most likely belongs to, or "No existing code" if none fits.',
  emerging_theme: 'Group the unlabelled reviews into 3-8 new themes that the labelled examples do NOT already cover; name each theme in 2-5 words. Reviews that fit an existing code go in a group named "Covered by existing codes".',
};

async function model3Assign({ reviews, annotations, mode }) {
  if (!PREDICTION_MODES[mode]) throw new Error(`Unknown prediction group mode "${mode}"`);
  const labelled = new Set(annotations.filter((a) => a.polarity > 0).map((a) => a.reviewId));
  const byId = new Map(reviews.map((r) => [r.id, r]));
  const examples = annotations.filter((a) => a.polarity > 0).slice(0, 80).map((a) => {
    const t = a.span ? a.span.text : byId.get(a.reviewId)?.text || '';
    return `- ${a.codeName}: "${t.replace(/\s+/g, ' ').slice(0, 300)}"`;
  });
  const targets = reviews.filter((r) => !labelled.has(r.id)).slice(0, 150);
  if (!targets.length) return { mode, groups: [] };
  const prompt = `You are model_3, a classifier that groups reviews for a qualitative researcher.
${PREDICTION_MODES[mode]}

LABELLED EXAMPLES (code: text):
${examples.join('\n') || '(none yet)'}

UNLABELLED REVIEWS:
${targets.map((r) => `[${r.id}] ${r.text.replace(/\s+/g, ' ').slice(0, 500)}`).join('\n')}

Reply with ONLY a JSON object: {"groups": [{"label": string, "reviewIds": [string, ...]}, ...]}. Put every unlabelled review id in exactly one group.`;
  const res = await callModel({
    role: 'model_3 assign', prompt,
    validate: (j) => {
      if (!Array.isArray(j.groups)) throw new Error('missing groups');
      return j;
    },
  });
  const valid = new Set(targets.map((r) => r.id));
  const assigned = new Map();
  for (const g of res.groups) {
    const label = String(g.label || 'Unnamed').slice(0, 80);
    for (const id of g.reviewIds || []) if (valid.has(String(id)) && !assigned.has(String(id))) assigned.set(String(id), label);
  }
  const groups = reviews.map((r) => ({
    reviewId: r.id,
    groupLabel: labelled.has(r.id) ? 'Already labelled' : assigned.get(r.id) || 'Ungrouped by model',
  }));
  return { mode, groups };
}

module.exports = {
  callModel, setProvider, extractJson, model1Train, model1Assign, model2Translate, model3Assign,
  SEMANTIC_MODES, PREDICTION_MODES, localLogistic,
};
