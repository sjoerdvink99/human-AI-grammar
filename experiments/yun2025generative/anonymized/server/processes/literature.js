// Literature mode — processes 6–8.
import { callModelValidated } from '../model1.js';
import { embed } from '../model2.js';
import { searchArxiv } from '../tools/tool5_search.js';
import { decompose, kmeansAssign, defaultK, composeTable } from '../tools/tool3_records.js';
import { representatives } from '../tools/tool1_match.js';
import { pivotAndChart } from '../tools/tool4_chart.js';
import { state } from '../state.js';

const norm = (s) => String(s).replace(/\s+/g, ' ').trim().toLowerCase();

// ---------------------------------------------------------------- P6
// (r20: instruction language) -> [tool_5 execute] -> (r21: artifact record)*
export async function p6_search(query, max = 60) {
  const r21 = await searchArxiv(query, max);
  state.query = query;
  state.records = r21;
  state.analyses = [];
  return r21;
}

// shared front of P7/P8: decompose -> translate -> assign -> match
async function clusterRecords(k) {
  const r21 = state.records;
  if (r21.length < 2) throw new Error('Search for at least 2 papers first');
  const { texts: r22, metadata: r23 } = decompose(r21); // tool_3 decompose
  const r24 = await embed(r22); // model_2 translate
  k = Number(k) || defaultK(r21.length);
  const r25 = kmeansAssign(r24, k); // tool_3 assign
  const r26 = representatives(r22, r24, r25, 5); // tool_1 match
  return { r22, r23, r24, r25, r26, k };
}

function finish(kind, labelsPerRecord, extra) {
  const table = composeTable(labelsPerRecord, extra.r23); // tool_3 compose
  const { pivot, svg } = pivotAndChart(table); // tool_4 translate
  const entry = { version: state.analyses.length + 1, kind, createdAt: new Date().toISOString(), table, pivot, svg, clusters: extra.clusters, themes: extra.themes, k: extra.k };
  state.analyses.push(entry);
  return entry;
}

// ---------------------------------------------------------------- P7
export async function p7_autoLabel(k) {
  const { r23, r25, r26, k: kk } = await clusterRecords(k);
  const r27 = await callModelValidated({ // model_1 generate~
    system: 'You name clusters of research papers with short, distinctive labels.',
    prompt: `Search query: ${state.query}\nEach cluster lists its most representative papers. Give each cluster a distinctive label of 2–6 words and a one-sentence description. Labels must be unique.\n\n${r26.map((c) => `## Cluster ${c.cluster} (${c.size} papers)\n${c.texts.map((t) => `- ${t}`).join('\n')}`).join('\n\n')}`,
    schema: { type: 'object', properties: { clusters: { type: 'array', items: { type: 'object', properties: { cluster: { type: 'integer' }, label: { type: 'string' }, description: { type: 'string' } }, required: ['cluster', 'label', 'description'] } } }, required: ['clusters'] },
  }, (o) => {
    const res = r26.map((c) => { const f = o.clusters.find((x) => x.cluster === c.cluster); return f && f.label.trim() ? { cluster: c.cluster, size: c.size, label: f.label.trim(), description: f.description.trim() } : null; });
    if (res.some((r) => !r)) throw new Error('every cluster needs a label');
    if (new Set(res.map((r) => norm(r.label))).size !== res.length) throw new Error('labels must be unique');
    return res;
  });
  const labelsPerRecord = r25.map((c) => r27[c].label);
  return finish('automatic', labelsPerRecord, { r23, clusters: r27, k: kk });
}

// ---------------------------------------------------------------- P8
// r21* -> [human specify] -> + (r31: instruction language)* -> … -> [model_1 compose]~ -> (r32: label language)* + r23*
export async function p8_themeLabel(themes, k) {
  const r31 = [...new Set((themes || []).map((t) => String(t).trim()).filter(Boolean))];
  if (!r31.length) throw new Error('Specify at least one theme');
  const { r23, r25, r26, k: kk } = await clusterRecords(k);
  const allowed = [...r31, 'Other'];
  const assignments = await callModelValidated({ // model_1 compose~
    system: 'You organize clusters of research papers under themes chosen by a researcher. You may only use the given themes or "Other".',
    prompt: `Themes chosen by the researcher:\n${r31.map((t) => `- ${t}`).join('\n')}\n\nFor each cluster below, choose the single theme that best fits its papers (or "Other" if none fits) and give a one-sentence rationale.\n\n${r26.map((c) => `## Cluster ${c.cluster} (${c.size} papers)\n${c.texts.map((t) => `- ${t}`).join('\n')}`).join('\n\n')}`,
    schema: { type: 'object', properties: { clusters: { type: 'array', items: { type: 'object', properties: { cluster: { type: 'integer' }, theme: { type: 'string', enum: allowed }, rationale: { type: 'string' } }, required: ['cluster', 'theme', 'rationale'] } } }, required: ['clusters'] },
  }, (o) => r26.map((c) => {
    const f = o.clusters.find((x) => x.cluster === c.cluster);
    if (!f) throw new Error(`cluster ${c.cluster} not assigned`);
    // constraint enforced in code: label must be one of the user's themes or "Other"
    const theme = allowed.find((t) => norm(t) === norm(f.theme)) || 'Other';
    return { cluster: c.cluster, size: c.size, label: theme, description: f.rationale.trim() };
  }));
  const r32 = r25.map((c) => assignments[c].label); // per-record theme label
  return finish('themed', r32, { r23, clusters: assignments, themes: r31, k: kk });
}
