// Model operations. One prompt per operation, built only from the representations in the
// state that precedes the step in the design. Outputs are validated before they are returned.
import { callModel } from './llm.js';
import { topoOrder, parentsOf, stepNumbers } from '../shared/tools.js';

const CODE_RULES = `Code rules:
- Python 3 with pandas, numpy and matplotlib only.
- Load the data with pd.read_csv(DATA_PATH). DATA_PATH is a predefined variable; never redefine it.
- Make one matplotlib figure per visualization (plt.figure() or plt.subplots()), give each a title, and do NOT call plt.show() or savefig.
- print() short, labeled results for non-visual steps.
- Keep the code in the same order as the steps and add a short comment above each block naming the step.`;

function numbered(code) {
  return code.split('\n').map((l, i) => `${String(i + 1).padStart(3)} | ${l}`).join('\n');
}

function graphListing(graph, { marks = false } = {}) {
  const nums = stepNumbers(graph);
  return topoOrder(graph).map((id) => {
    const n = graph.nodes.find((x) => x.id === id);
    const deps = parentsOf(graph, id).map((p) => nums.get(p)).filter(Boolean);
    const mark = marks && n.status === 'pending' ? ' [CHANGED BY USER - update code]' : marks && n.status === 'code-edited' ? ' [code was hand-edited]' : '';
    return `- step ${nums.get(id)} (id=${id})${deps.length ? ` after step ${deps.join(',')}` : ''}: ${n.text}${mark}`;
  }).join('\n');
}

function cleanCode(code) {
  let c = String(code || '').replace(/^```(?:python)?\n?/i, '').replace(/\n?```\s*$/, '');
  if (!c.trim()) throw new Error('Model returned empty code');
  return c.replace(/\s+$/, '') + '\n';
}

// P1 [model generate]~ : r3 (prompt) -> r4 (code)
export async function generateCode({ prompt }) {
  const out = await callModel({
    system: `You write data-analysis code that follows a user's step list exactly.\n${CODE_RULES}\nReturn JSON {"code": string} with the full program.`,
    prompt,
    schema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
  });
  return { code: cleanCode(out.code) };
}

// P2 [model decompose]~ : r2 + r4 -> r5* (code segments mapped to steps)
export async function decomposeCode({ graph, code }) {
  const lineCount = code.split('\n').length;
  const out = await callModel({
    system: `You split analysis code into consecutive segments and map each to the user's step it implements.
Every non-blank, non-import line should belong to exactly one segment. Use nodeId = the step id when the segment implements that step,
or nodeId = null when the code does something the steps do not mention (then describe it in one short imperative sentence).
Return JSON {"segments":[{"nodeId": string|null, "description": string, "startLine": int, "endLine": int}]}.`,
    prompt: `Steps:\n${graphListing(graph)}\n\nCode (line numbers on the left):\n${numbered(code)}`,
    schema: {
      type: 'object',
      properties: {
        segments: {
          type: 'array',
          items: {
            type: 'object',
            properties: { nodeId: { type: ['string', 'null'] }, description: { type: 'string' }, startLine: { type: 'integer' }, endLine: { type: 'integer' } },
            required: ['nodeId', 'description', 'startLine', 'endLine'],
          },
        },
      },
      required: ['segments'],
    },
  });
  const ids = new Set(graph.nodes.map((n) => n.id));
  const segments = (out.segments || [])
    .filter((s) => Number.isInteger(s.startLine) && Number.isInteger(s.endLine) && s.startLine >= 1 && s.endLine <= lineCount && s.startLine <= s.endLine)
    .map((s) => ({ nodeId: s.nodeId && ids.has(s.nodeId) ? s.nodeId : null, description: String(s.description || '').trim(), startLine: s.startLine, endLine: s.endLine }));
  return { segments };
}

// P3 [model generate]~ : r2 + r4 -> r6 (review note, instruction to the user)
export async function reviewSteps({ graph, code }) {
  const out = await callModel({
    system: `You review a user's analysis steps against the code generated from them.
Write ONE short note (max 3 sentences) addressed to the user that points out the most important ambiguity, missing detail,
or place where the code had to assume something the steps do not say, and tell them how to rewrite which step.
Return JSON {"note": string}.`,
    prompt: `Steps:\n${graphListing(graph)}\n\nCode:\n${numbered(code)}`,
    schema: { type: 'object', properties: { note: { type: 'string' } }, required: ['note'] },
  });
  const note = String(out.note || '').trim();
  if (!note) throw new Error('Empty review');
  return { note };
}

// P3 / P4 / P7 [model modify]~ : r2 (edited) + r4 -> r4' (code updated to match steps)
export async function modifyCode({ graph, code, datasetInfo, removedSteps = [] }) {
  const out = await callModel({
    system: `You update existing analysis code so it matches the user's current step list.
Steps marked [CHANGED BY USER] were added or edited since the code was written: implement them exactly.
Keep code for unchanged steps as it is where possible (including hand-edited code), remove code for steps that no longer exist.
${CODE_RULES}
Return JSON {"code": string} with the full updated program.`,
    prompt: `${datasetInfo ? `Dataset columns: ${datasetInfo.columns.join(', ')}\n\n` : ''}Current steps:\n${graphListing(graph, { marks: true })}\n${removedSteps.length ? `\nSteps the user deleted (remove their code):\n${removedSteps.map((t) => `- ${t}`).join('\n')}\n` : ''}\nCurrent code:\n${code}`,
    schema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
  });
  return { code: cleanCode(out.code) };
}

// P4 [model generate]~ : r2 + r4 -> r7* (suggested next steps)
export async function suggestSteps({ graph, code }) {
  const out = await callModel({
    system: `You propose next analysis steps a user could add to their step list.
Give 3 to 5 distinct, concrete suggestions, each one imperative sentence under 20 words, that build on the existing steps and are not already covered.
Return JSON {"suggestions": string[]}.`,
    prompt: `Steps:\n${graphListing(graph)}\n\nCode:\n${code}`,
    schema: { type: 'object', properties: { suggestions: { type: 'array', items: { type: 'string' } } }, required: ['suggestions'] },
  });
  const suggestions = [...new Set((out.suggestions || []).map((s) => String(s).trim()).filter(Boolean))].slice(0, 5);
  if (!suggestions.length) throw new Error('No suggestions returned');
  return { suggestions };
}

// P5 [model match] : r8 (selected text) + r2 + r4 -> r9* (matching code lines)
export async function matchSelection({ selection, stepText, graph, code }) {
  const lineCount = code.split('\n').length;
  const out = await callModel({
    system: `You locate the code lines that implement a phrase the user selected in one of their analysis steps.
Return the smallest line ranges that implement exactly what the selected phrase says (not the whole step), each with a short explanation.
Return JSON {"matches":[{"startLine": int, "endLine": int, "explanation": string}]}. Return an empty list if nothing matches.`,
    prompt: `Selected phrase: "${selection}"\nFrom step: "${stepText}"\n\nAll steps:\n${graphListing(graph)}\n\nCode:\n${numbered(code)}`,
    schema: {
      type: 'object',
      properties: { matches: { type: 'array', items: { type: 'object', properties: { startLine: { type: 'integer' }, endLine: { type: 'integer' }, explanation: { type: 'string' } }, required: ['startLine', 'endLine', 'explanation'] } } },
      required: ['matches'],
    },
  });
  const matches = (out.matches || []).filter((m) => Number.isInteger(m.startLine) && Number.isInteger(m.endLine) && m.startLine >= 1 && m.startLine <= m.endLine && m.endLine <= lineCount);
  return { matches };
}
