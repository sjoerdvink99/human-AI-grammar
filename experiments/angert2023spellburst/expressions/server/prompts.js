// One prompt per model operation in the design. Each function takes a typed
// request record (composed by the client: `[tool_1 compose]`) and returns a
// validated, typed result. Generative outputs are validated here, where they are
// produced, and the model is asked once more if validation fails.
import { callModel } from './model.js';

const FAST_MODEL = process.env.FAST_MODEL || 'haiku';

const SKETCH_RULES = `The code is a p5.js (v2) sketch in global mode.
Rules for any sketch you write:
- Define function setup() (calling createCanvas, at most 600x600) and, if animated, function draw().
- Use only p5.js and plain JavaScript; no external assets, images, fonts, network requests, DOM libraries or imports.
- Keep it self-contained and fast (no unbounded loops).
- Keep top-level numeric settings as top-level \`let NAME = number;\` declarations so they can be tuned.`;

const SEMANTIC_BEGIN = '// @semantic-begin';
const SEMANTIC_END = '// @semantic-end';

// ---------- helpers ----------

export function extractCodeBlock(text) {
  const fence = text.match(/```(?:javascript|js|p5)?\s*\n([\s\S]*?)```/i);
  return (fence ? fence[1] : text).trim();
}

export function validateSketch(code) {
  if (!code || code.length < 20) throw new Error('The model returned no code.');
  if (!/function\s+(setup|draw)\s*\(/.test(code)) throw new Error('The sketch must define function setup() or function draw().');
  if (/\bimport\s+.*from\b|\brequire\s*\(/.test(code)) throw new Error('The sketch must not import modules.');
  try {
    // Syntax check only; the code is not run here.
    new Function(code);
  } catch (e) {
    throw new Error(`The sketch has a syntax error: ${e.message}`);
  }
  return code;
}

export function extractJson(text) {
  const fence = text.match(/```(?:json)?\s*\n([\s\S]*?)```/i);
  const body = fence ? fence[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('The model returned no JSON.');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

async function withRetry(build, parse, model) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { system, prompt } = build();
    const fullPrompt = lastError
      ? `${prompt}\n\nYour previous answer was rejected: ${lastError.message}\nAnswer again, following the format exactly.`
      : prompt;
    const text = await callModel({ system, prompt: fullPrompt, model });
    try {
      return parse(text);
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError;
}

function lineageText(lineage) {
  if (!Array.isArray(lineage) || lineage.length === 0) return '(this is an original sketch)';
  return lineage.map((s, i) => `${i + 1}. ${s}`).join('\n');
}

const codeOnly = (text) => validateSketch(extractCodeBlock(text));

// ---------- [model modify]~  (processes 2, 13, 14) ----------

export function modifyCode({ code, prompt, lineage }) {
  return withRetry(
    () => ({
      system: `You modify p5.js sketches according to a user's instruction.\n${SKETCH_RULES}\nReturn only the complete modified sketch in one \`\`\`javascript code block, with no explanation.`,
      prompt: `Edit history that led to this sketch:\n${lineageText(lineage)}\n\nCurrent sketch:\n\`\`\`javascript\n${code}\n\`\`\`\n\nInstruction: ${prompt}`,
    }),
    (text) => ({ code: codeOnly(text) }),
  );
}

// ---------- [model generate]~ prompt autocomplete (process 3) ----------

export function autocomplete({ code, prompt }) {
  return withRetry(
    () => ({
      system: `You help a creative coder write instructions for changing a p5.js sketch. Given the sketch and the instruction they have started typing, propose 4 distinct, concrete continuations of their text. Each continuation is the text that comes right after what they typed (do not repeat their text), short (max 12 words) and visually meaningful for this sketch. Return only a JSON array of 4 strings.`,
      prompt: `Sketch:\n\`\`\`javascript\n${code}\n\`\`\`\n\nInstruction typed so far: "${prompt}"`,
    }),
    (text) => {
      const arr = extractJson(text);
      if (!Array.isArray(arr)) throw new Error('Expected a JSON array of strings.');
      const suggestions = [...new Set(arr.filter((s) => typeof s === 'string').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 5);
      if (suggestions.length === 0) throw new Error('Expected at least one suggestion.');
      return { suggestions };
    },
    FAST_MODEL,
  );
}

// ---------- [model generate]~ semantic map (process 4, step 1) ----------

export function validateSemanticMap(map) {
  if (!Array.isArray(map) || map.length < 2 || map.length > 5) throw new Error('Expected 2 to 5 semantic dimensions.');
  const names = new Set();
  return map.map((d) => {
    const name = String(d.name || '').trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name)) throw new Error(`Dimension name "${name}" must be a JavaScript identifier.`);
    if (names.has(name)) throw new Error(`Duplicate dimension "${name}".`);
    names.add(name);
    const min = Number(d.min ?? 0);
    const max = Number(d.max ?? 1);
    if (!(Number.isFinite(min) && Number.isFinite(max) && min < max)) throw new Error(`Dimension "${name}" needs numeric min < max.`);
    let def = Number(d.default ?? (min + max) / 2);
    if (!Number.isFinite(def)) def = (min + max) / 2;
    def = Math.min(max, Math.max(min, def));
    return {
      name,
      description: String(d.description || ''),
      lowLabel: String(d.lowLabel || 'less'),
      highLabel: String(d.highLabel || 'more'),
      min,
      max,
      step: Number(d.step) > 0 ? Number(d.step) : (max - min) / 100,
      default: def,
    };
  });
}

export function semanticMap({ code, prompt, lineage }) {
  return withRetry(
    () => ({
      system: `You turn a user's instruction for a p5.js sketch into a small set of semantic dimensions: continuous, perceptual qualities the user could tune with sliders to explore variations of what they asked for (e.g. "warmth", "density", "chaos"). Return only JSON: an array of 2 to 5 objects {"name": camelCase identifier, "description": one sentence on what it changes visually, "lowLabel": short word for the low end, "highLabel": short word for the high end, "min": number, "max": number, "step": number, "default": number}. Prefer the range 0..1.`,
      prompt: `Edit history that led to this sketch:\n${lineageText(lineage)}\n\nSketch:\n\`\`\`javascript\n${code}\n\`\`\`\n\nInstruction: ${prompt}`,
    }),
    (text) => ({ semanticMap: validateSemanticMap(extractJson(text)) }),
  );
}

// ---------- [model generate]~ parameterized code (process 4, step 2) ----------

export function parseSemanticBlock(code) {
  const re = new RegExp(`${escapeRe(SEMANTIC_BEGIN)}\\s*\\n\\s*const\\s+SEMANTIC\\s*=\\s*(\\{[\\s\\S]*?\\});?\\s*\\n\\s*${escapeRe(SEMANTIC_END)}`);
  const m = code.match(re);
  if (!m) return null;
  return JSON.parse(m[1]);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

export function semanticCode({ code, prompt, semanticMap: map }) {
  const dims = validateSemanticMap(map);
  const block = `${SEMANTIC_BEGIN}\nconst SEMANTIC = ${JSON.stringify(Object.fromEntries(dims.map((d) => [d.name, d.default])))};\n${SEMANTIC_END}`;
  return withRetry(
    () => ({
      system: `You rewrite a p5.js sketch so that it fulfils an instruction AND exposes semantic dimensions as live parameters.\n${SKETCH_RULES}\nThe sketch MUST begin with exactly this block (same markers, valid JSON object literal, same keys), and every dimension must visibly influence the drawing through SEMANTIC.<name>:\n${block}\nReturn only the complete sketch in one \`\`\`javascript code block.`,
      prompt: `Semantic dimensions:\n${JSON.stringify(dims, null, 2)}\n\nOriginal sketch:\n\`\`\`javascript\n${code}\n\`\`\`\n\nInstruction: ${prompt}`,
    }),
    (text) => {
      const out = codeOnly(text);
      let values;
      try {
        values = parseSemanticBlock(out);
      } catch {
        throw new Error('The SEMANTIC block is not a valid JSON object literal.');
      }
      if (!values) throw new Error('The sketch is missing the // @semantic-begin ... // @semantic-end block.');
      const missing = dims.filter((d) => typeof values[d.name] !== 'number').map((d) => d.name);
      if (missing.length) throw new Error(`The SEMANTIC block is missing numeric keys: ${missing.join(', ')}.`);
      return { code: out };
    },
  );
}

// ---------- [model generate]~ ×2 merge (process 10) ----------

const labelled = (codes) =>
  codes.map((c, i) => `Sketch ${String.fromCharCode(65 + i)}:\n\`\`\`javascript\n${c}\n\`\`\``).join('\n\n');

export function mergePrompt({ codes }) {
  return withRetry(
    () => ({
      system: `You plan how to merge several p5.js sketches into one coherent new sketch. Read the sketches and write a short instruction (2-4 sentences) naming which visual elements, behaviours and styles to take from each sketch (refer to them as Sketch A, B, ...) and how to combine them. Return only the instruction text, no code.`,
      prompt: labelled(codes),
    }),
    (text) => {
      const t = text.replace(/```[\s\S]*?```/g, '').trim();
      if (t.length < 10) throw new Error('The merge instruction is empty.');
      return { mergePrompt: t };
    },
  );
}

export function mergeCode({ codes, mergePrompt: plan }) {
  return withRetry(
    () => ({
      system: `You merge several p5.js sketches into one new sketch following a merge instruction.\n${SKETCH_RULES}\nReturn only the complete merged sketch in one \`\`\`javascript code block.`,
      prompt: `${labelled(codes)}\n\nMerge instruction: ${plan}`,
    }),
    (text) => ({ code: codeOnly(text) }),
  );
}

// ---------- [model extract]~ element extraction (process 11) ----------

export function extractElement({ code, prompt }) {
  return withRetry(
    () => ({
      system: `You extract one element or behaviour out of a p5.js sketch into a new standalone sketch that contains only that element (keep its look and behaviour, drop everything else, keep a neutral background).\n${SKETCH_RULES}\nReturn only the complete new sketch in one \`\`\`javascript code block.`,
      prompt: `Sketch:\n\`\`\`javascript\n${code}\n\`\`\`\n\nExtract: ${prompt}`,
    }),
    (text) => ({ code: codeOnly(text) }),
  );
}

// ---------- [model extract]~ comparison (process 12) ----------

export function compare({ codes }) {
  return withRetry(
    () => ({
      system: `You compare p5.js sketches for a creative coder. Explain in plain language how they differ in what they draw, colours, composition, motion and code structure, then what they share. Refer to them as Sketch A, B, ... Use short bullet points ("- "), at most 12 lines in total, plain text without markdown emphasis or code blocks.`,
      prompt: labelled(codes),
    }),
    (text) => {
      const t = text.replace(/```[\s\S]*?```/g, '').replace(/\*\*(.+?)\*\*/g, '$1').trim();
      if (t.length < 10) throw new Error('The comparison is empty.');
      return { summary: t };
    },
  );
}
