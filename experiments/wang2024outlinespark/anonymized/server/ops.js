// [model …] operations: typed input → callModel → validated typed output.
import path from 'node:path';
import { callModel, mapLimit } from './model.js';
import { UPLOAD_DIR } from './store.js';
import { extractPrompt, candidatesPrompt, shortlistPrompt, matchPrompt, explainPrompt, selectionPrompt } from './prompts.js';
import { schemaOutline, dimensionsOf, validateEvidence, newId } from './tools.js';

const CONCURRENCY = Number(process.env.SYSTEMX_CONCURRENCY || 3);
const str = (v, field) => { if (typeof v !== 'string' || !v.trim()) throw new Error(`${field} must be a non-empty string`); return v.trim(); };
const arr = (v, field) => { if (!Array.isArray(v)) throw new Error(`${field} must be an array`); return v; };

/* P1 [model extract]~ r1 → r2 */
export async function extractDocument(doc) {
  const imagePaths = (doc.images || []).map((i) => path.join(UPLOAD_DIR, i.file));
  return callModel({
    system: extractPrompt.system,
    prompt: extractPrompt.build(doc, imagePaths),
    imageDirs: imagePaths.length ? [UPLOAD_DIR] : [],
    validate: (o) => ({
      summary: str(o.summary, 'summary'),
      concepts: arr(o.concepts, 'concepts').map((c) => String(c).toLowerCase().trim()).filter(Boolean).slice(0, 8),
    }),
  });
}

/* P3 [model extract]~ r1 + r4 → r5 */
export async function proposeCandidates(documents, schemaNodes) {
  const dims = dimensionsOf(schemaNodes);
  const dimIds = dims.map((d) => d.id);
  const existing = new Set(schemaNodes.map((n) => `${n.parentId}|${n.label.toLowerCase()}`));
  return callModel({
    system: candidatesPrompt.system,
    prompt: candidatesPrompt.build(documents, schemaOutline(schemaNodes), dimIds),
    validate: (o) => {
      const out = arr(o.candidates, 'candidates').flatMap((c) => {
        const kind = c.kind === 'category' ? 'category' : 'dimension';
        const parentId = kind === 'dimension' ? 'root' : c.parentId;
        if (kind === 'category' && !dimIds.includes(parentId)) return []; // must attach to an existing dimension
        const text = String(c.text || '').trim();
        if (!text || existing.has(`${parentId}|${text.toLowerCase()}`)) return [];
        return [{ id: newId('cand'), text, kind, parentId, rationale: String(c.rationale || '') }];
      });
      if (!out.length) throw new Error('no usable candidates');
      return out;
    },
  });
}

/* P3 [model select] r5 + r6 → r7 */
export async function shortlistCandidates(candidates, criteria, schemaNodes) {
  // the criteria constrain what may be selected; enforce them in code, not only in the prompt
  const eligible = candidates.filter((c) =>
    (criteria.kind === 'any' || c.kind === criteria.kind) &&
    (!criteria.targetId || criteria.targetId === 'any' || c.parentId === criteria.targetId));
  if (!eligible.length) return [];
  return callModel({
    system: shortlistPrompt.system,
    prompt: shortlistPrompt.build(eligible, criteria, schemaOutline(schemaNodes)),
    validate: (o) => {
      const seen = new Set();
      return arr(o.selected, 'selected').flatMap((s) => {
        const c = eligible.find((x) => x.id === s.candidateId);
        if (!c || seen.has(c.id)) return [];
        seen.add(c.id);
        return [{ candidateId: c.id, text: c.text, kind: c.kind, parentId: c.parentId, reason: String(s.reason || '') }];
      }).slice(0, criteria.max);
    },
  });
}

/* P4 [model match] r1 + r10 → r11 + r12 (grouped per document) */
export async function matchTasks(documents, tasks) {
  const byDoc = new Map();
  tasks.forEach((t) => byDoc.set(t.docId, [...(byDoc.get(t.docId) || []), t]));
  const groups = [...byDoc.entries()];
  const results = await mapLimit(groups, CONCURRENCY, async ([docId, docTasks]) => {
    const doc = documents.find((d) => d.id === docId);
    return callModel({
      system: matchPrompt.system,
      prompt: matchPrompt.build(doc, docTasks),
      validate: (o) => {
        const matches = arr(o.matches, 'matches');
        return docTasks.map((t) => {
          const m = matches.find((x) => x.taskId === t.taskId) || {};
          const categoryId = t.categories.some((c) => c.id === m.categoryId) ? m.categoryId : null;
          const conf = Number(m.confidence);
          return {
            assignment: { taskId: t.taskId, docId, dimensionId: t.dimensionId, categoryId, ...validateEvidence(doc.text, m.evidence), modified: false },
            confidence: Number.isFinite(conf) ? Math.min(1, Math.max(0, conf)) : 0,
          };
        });
      },
    });
  });
  return results.flat();
}

/* P4 / P5 [model translate]~ r11 (+ r12) → r13 */
export async function explainAssignments(documents, assignments, confidences, schemaNodes) {
  const label = (id) => schemaNodes.find((n) => n.id === id)?.label || 'none of the categories';
  const byDoc = new Map();
  assignments.forEach((a) => byDoc.set(a.docId, [...(byDoc.get(a.docId) || []), a]));
  const results = await mapLimit([...byDoc.entries()], CONCURRENCY, async ([docId, items]) => {
    const doc = documents.find((d) => d.id === docId);
    const prepared = items.map((a) => ({
      taskId: a.taskId, dimensionLabel: label(a.dimensionId), categoryLabel: label(a.categoryId),
      evidence: a.evidence, confidence: a.modified ? null : confidences[a.taskId]?.toFixed?.(2),
    }));
    return callModel({
      system: explainPrompt.system,
      prompt: explainPrompt.build(doc, prepared),
      validate: (o) => {
        const rs = arr(o.rationales, 'rationales');
        return items.map((a) => [a.taskId, String(rs.find((r) => r.taskId === a.taskId)?.rationale || '').trim()]);
      },
    });
  });
  return Object.fromEntries(results.flat());
}

/* P8 [model translate]~ r1 + r15 → r13_3 */
export async function describeSelection(documents, selection) {
  const docs = selection.map((s) => documents.find((d) => d.id === s.docId)).filter(Boolean);
  return callModel({
    system: selectionPrompt.system,
    prompt: selectionPrompt.build(docs),
    validate: (o) => {
      const ps = arr(o.paragraphs, 'paragraphs');
      return Object.fromEntries(docs.map((d) => [d.id, String(ps.find((p) => p.docId === d.id)?.text || '').trim()]));
    },
  });
}
