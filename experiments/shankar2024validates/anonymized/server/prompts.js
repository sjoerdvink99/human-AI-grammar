// Model operations. One prompt per operation, built only from the
// representations in the preceding state of the design.
import { callModel } from './llm.js';
import { compileAssertion } from './tools.js';

const MAX_OUTPUTS_IN_CONTEXT = 25;
const clip = (s, n = 1500) => (s.length > n ? `${s.slice(0, n)}…` : s);
const fmtInput = (input) => (typeof input === 'string' ? input : JSON.stringify(input));

function outputsBlock(outputs, grades) {
  const byId = new Map((grades || []).map((g) => [g.outputId, g]));
  return outputs.slice(0, MAX_OUTPUTS_IN_CONTEXT).map((o) => {
    const g = byId.get(o.id);
    const gradeAttr = g ? ` human_grade="${g.grade}"${g.note ? ` human_note="${g.note.replace(/"/g, "'")}"` : ''}` : '';
    return `<output id="${o.id}"${gradeAttr}>\n<input>${clip(fmtInput(o.input))}</input>\n<response>${clip(o.output)}</response>\n</output>`;
  }).join('\n');
}

/** P1 [model_1 generate]~ : r1 prompt + r2 outputs + r3 grades -> r4_1 criteria* */
export async function generateCriteria({ prompt, outputs, grades }) {
  const schema = {
    type: 'object',
    properties: {
      criteria: {
        type: 'array', minItems: 1, maxItems: 8,
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            implementation: { type: 'string', enum: ['code', 'llm'] },
          },
          required: ['name', 'description', 'implementation'],
        },
      },
    },
    required: ['criteria'],
  };
  const res = await callModel({
    role: 'model_1',
    system: 'You help people decide how to evaluate the outputs of an LLM prompt. You propose concrete, independently checkable evaluation criteria.',
    prompt: `Here is a prompt that is run by an LLM pipeline:\n<prompt>\n${prompt}\n</prompt>\n\nHere are outputs it produced. Some have been graded by a person ("good" or "bad", with an optional note):\n${outputsBlock(outputs, grades)}\n\nPropose 3 to 6 evaluation criteria that a good response must satisfy. Base them on the prompt's requirements and on what distinguishes the bad-graded outputs from the good ones. For each criterion give a short name, a one-sentence description phrased so that an output either passes or fails, and an implementation type: "code" if it can be checked reliably by a short deterministic program (format, length, required or forbidden strings, valid JSON), otherwise "llm".`,
    schema,
  });
  return validateCriteria(res.criteria);
}

export function validateCriteria(list) {
  if (!Array.isArray(list)) throw new Error('Model returned no criteria');
  return list
    .filter((c) => c && typeof c.name === 'string' && c.name.trim() && typeof c.description === 'string')
    .map((c) => ({
      name: c.name.trim(),
      description: c.description.trim(),
      implementation: c.implementation === 'code' ? 'code' : 'llm',
    }));
}

/** P4 [model_2 generate]~ : r6 code criterion + r2 outputs -> r7 assertions* */
export async function generateAssertions({ criterion, outputs }) {
  const schema = {
    type: 'object',
    properties: {
      assertions: {
        type: 'array', minItems: 1, maxItems: 4,
        items: { type: 'object', properties: { code: { type: 'string' }, rationale: { type: 'string' } }, required: ['code'] },
      },
    },
    required: ['assertions'],
  };
  const res = await callModel({
    role: 'model_2',
    system: 'You write small, deterministic JavaScript assertion functions that check LLM outputs against an evaluation criterion.',
    prompt: `Criterion: ${criterion.name}\nDescription: ${criterion.description}\n\nExample outputs the assertion will run on:\n${outputsBlock(outputs.slice(0, 8), [])}\n\nWrite 2 or 3 different candidate implementations of this criterion, varying in strictness or approach. Each must be plain JavaScript (no imports, no require, no network, no async) defining exactly:\n\nfunction assertion(input, output) { /* return true if the output passes */ }\n\n\`input\` is the pipeline input (a string or an object), \`output\` is the response string. Return a boolean.`,
    schema,
  });
  const valid = [];
  for (const a of res.assertions || []) {
    if (typeof a?.code !== 'string') continue;
    try { compileAssertion(a.code); valid.push({ code: a.code, rationale: a.rationale || '' }); } catch { /* drop invalid code */ }
  }
  if (!valid.length) throw new Error(`No valid assertion code generated for "${criterion.name}"`);
  return valid;
}

/** P5 [model_2 generate]~ : r9 llm criterion + r2 outputs -> r10 judge prompts* */
export async function generateJudgePrompts({ criterion, outputs }) {
  const schema = {
    type: 'object',
    properties: {
      judgePrompts: {
        type: 'array', minItems: 1, maxItems: 4,
        items: { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] },
      },
    },
    required: ['judgePrompts'],
  };
  const res = await callModel({
    role: 'model_2',
    system: 'You write grading instructions for an LLM judge that decides whether an output passes an evaluation criterion.',
    prompt: `Criterion: ${criterion.name}\nDescription: ${criterion.description}\n\nExample outputs the judge will grade:\n${outputsBlock(outputs.slice(0, 8), [])}\n\nWrite 2 or 3 different candidate judge instructions for this criterion, varying in strictness or in what they emphasise. Each instruction is addressed to a judge that sees one input and response and must answer pass or fail.`,
    schema,
  });
  const valid = (res.judgePrompts || []).map((p) => p?.prompt?.trim()).filter(Boolean);
  if (!valid.length) throw new Error(`No judge prompts generated for "${criterion.name}"`);
  return valid;
}

/** P5 [model_3 evaluate] : r10 judge prompt + r2 outputs -> r11 rows */
export async function judgeOutputs({ judgePrompt, outputs }) {
  const schema = {
    type: 'object',
    properties: {
      verdicts: {
        type: 'array',
        items: {
          type: 'object',
          properties: { outputId: { type: 'string' }, pass: { type: 'boolean' }, reason: { type: 'string' } },
          required: ['outputId', 'pass'],
        },
      },
    },
    required: ['verdicts'],
  };
  const block = outputs.map((o) => `<output id="${o.id}">\n<input>${clip(fmtInput(o.input))}</input>\n<response>${clip(o.output)}</response>\n</output>`).join('\n');
  const res = await callModel({
    role: 'model_3',
    system: 'You are a strict evaluator. You apply the given grading instruction to each output independently and answer pass or fail.',
    prompt: `Grading instruction:\n<instruction>\n${judgePrompt}\n</instruction>\n\nApply it to each of the following outputs and return one verdict per output id.\n${block}`,
    schema,
  });
  const map = new Map();
  for (const v of res.verdicts || []) if (v && typeof v.pass === 'boolean') map.set(String(v.outputId), v);
  // Validate: every output must receive a verdict.
  return outputs.map((o) => {
    const v = map.get(o.id);
    return v ? { outputId: o.id, pass: v.pass, reason: v.reason || '' } : { outputId: o.id, pass: null, error: 'no verdict returned' };
  });
}
