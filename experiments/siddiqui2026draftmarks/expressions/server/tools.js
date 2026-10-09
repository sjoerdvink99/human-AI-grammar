// Deterministic tool steps (tool_1, tool_2). Names follow the design.

export const READER_ROLES = ['instructor', 'peer_reviewer', 'editor', 'general_reader'];

export const ROLE_INFO = {
  instructor: {
    title: 'Instructor',
    description: 'Assesses the writer\'s own work and learning; needs to see where AI shaped content and how it was asked for.',
    showPrompts: true,
    showRevisions: true,
    minChars: 0,
  },
  peer_reviewer: {
    title: 'Peer reviewer',
    description: 'Gives feedback on the ideas and argument; interested in what the writer asked the AI to do.',
    showPrompts: true,
    showRevisions: false,
    minChars: 0,
  },
  editor: {
    title: 'Editor',
    description: 'Checks quality and accountability of the final text; interested in how AI text was revised by the writer.',
    showPrompts: false,
    showRevisions: true,
    minChars: 15,
  },
  general_reader: {
    title: 'General reader',
    description: 'Reads the finished piece; only wants to know which substantial parts came from AI.',
    showPrompts: false,
    showRevisions: false,
    minChars: 15,
  },
};

export const FEEDBACK_LABELS = ['review_closely', 'worth_noting', 'routine'];

const EMPHASIS = { review_closely: 'strong', worth_noting: 'light', routine: 'subtle' };
export const ENCODING_LABELS = ['strong', 'light', 'subtle'].flatMap((e) => [`${e}-solid`, `${e}-dashed`]);

/** Expand run-length origins [[len, origin], …] to one origin per character. */
export function expandOrigins(runs, length) {
  const out = [];
  for (const [len, origin] of runs || []) for (let i = 0; i < len; i++) out.push(origin);
  while (out.length < length) out.push('h');
  out.length = length;
  return out;
}

/**
 * tool_1 extract: draft_2 + prompt + ai_output (+ the editor's provenance log) -> editor_history_1 (graph).
 * Nodes: prompt, output, segment. Edges: prompt -generated-> output, output -inserted_as-> segment.
 */
export function tool1Extract({ draft, origins, prompts, outputs }) {
  const chars = expandOrigins(origins, draft.length);
  const nodes = [];
  const edges = [];
  for (const p of prompts) nodes.push({ id: p.id, type: 'prompt', text: p.text, at: p.createdAt });
  const outputById = new Map(outputs.map((o) => [o.id, o]));

  // Segments: maximal runs of characters with the same origin.
  const segments = [];
  let start = 0;
  for (let i = 1; i <= draft.length; i++) {
    if (i === draft.length || chars[i] !== chars[start]) {
      if (i > start) {
        const origin = outputById.has(chars[start]) ? chars[start] : 'h';
        const prev = segments[segments.length - 1];
        if (prev && prev.origin === origin) prev.end = i;
        else segments.push({ start, end: i, origin });
      }
      start = i;
    }
  }
  segments.forEach((s, k) => {
    const node = {
      id: `S${k + 1}`,
      type: 'segment',
      start: s.start,
      end: s.end,
      text: draft.slice(s.start, s.end),
      kind: s.origin === 'h' ? 'human' : 'ai',
      outputId: s.origin === 'h' ? null : s.origin,
    };
    nodes.push(node);
    if (node.outputId) edges.push({ from: node.outputId, to: node.id, type: 'inserted_as' });
  });

  for (const o of outputs) {
    const kept = segments
      .filter((s) => s.origin === o.id)
      .map((s) => draft.slice(s.start, s.end))
      .join('');
    nodes.push({
      id: o.id,
      type: 'output',
      promptId: o.promptId,
      text: o.text,
      keptText: kept,
      used: kept.length > 0,
      revised: kept.length > 0 && normalize(kept) !== normalize(o.text),
    });
    if (o.promptId) edges.push({ from: o.promptId, to: o.id, type: 'generated' });
  }
  return { nodes, edges, draftLength: draft.length };
}

function normalize(s) {
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * tool_2 select: editor_history_1 + reader_role_1 -> relevant_traces_1 (graph).
 * One trace per AI output that survives in the draft, filtered by what the role needs to see.
 */
export function tool2Select(history, role) {
  const policy = ROLE_INFO[role];
  if (!policy) throw new Error(`Unknown reader role: ${role}`);
  const byId = new Map(history.nodes.map((n) => [n.id, n]));
  const nodes = [];
  const edges = [];
  const traces = [];
  for (const out of history.nodes.filter((n) => n.type === 'output' && n.used)) {
    if (out.keptText.trim().length < policy.minChars) continue;
    const segIds = history.edges.filter((e) => e.from === out.id && e.type === 'inserted_as').map((e) => e.to);
    const prompt = out.promptId ? byId.get(out.promptId) : null;
    const trace = { id: `T_${out.id}`, outputId: out.id, segmentIds: segIds, revised: out.revised, keptText: out.keptText };
    const outNode = { id: out.id, type: 'output', revised: out.revised, keptText: out.keptText };
    if (policy.showRevisions) outNode.text = out.text; // original AI output only for roles that inspect revisions
    nodes.push(outNode);
    for (const sid of segIds) {
      nodes.push(byId.get(sid));
      edges.push({ from: out.id, to: sid, type: 'inserted_as' });
    }
    if (policy.showPrompts && prompt) {
      nodes.push(prompt);
      edges.push({ from: prompt.id, to: out.id, type: 'generated' });
      trace.promptId = prompt.id;
      trace.promptText = prompt.text;
    }
    if (policy.showRevisions && out.revised) trace.originalText = out.text;
    traces.push(trace);
  }
  return { nodes, edges, traces };
}

/** Validate model_2's labels: exactly one allowed label per trace. */
export function validateFeedbackLabels(raw, traces) {
  const list = Array.isArray(raw?.labels) ? raw.labels : [];
  const byTrace = new Map();
  for (const item of list) {
    if (!item || typeof item.traceId !== 'string') continue;
    if (!FEEDBACK_LABELS.includes(item.label)) continue;
    byTrace.set(item.traceId, item.label);
  }
  const missing = traces.filter((t) => !byTrace.has(t.id)).map((t) => t.id);
  return { labels: traces.map((t) => ({ traceId: t.id, label: byTrace.get(t.id) })), missing };
}

/** tool_2 assign: relevant_traces_1 + feedback_labels_1* -> encoding_labels_1*. */
export function tool2AssignEncoding(traces, feedbackLabels) {
  const fb = new Map(feedbackLabels.map((l) => [l.traceId, l.label]));
  return traces.map((t) => ({
    traceId: t.id,
    encoding: `${EMPHASIS[fb.get(t.id)] || 'subtle'}-${t.revised ? 'dashed' : 'solid'}`,
  }));
}

/** tool_2 compose: draft_2 + relevant_traces_1 + encoding_labels_1* -> process_schema_1 (graph). */
export function tool2Compose(draft, relevantTraces, encodingLabels) {
  const enc = new Map(encodingLabels.map((e) => [e.traceId, e.encoding]));
  const segOwner = new Map();
  for (const t of relevantTraces.traces) for (const sid of t.segmentIds) segOwner.set(sid, t);
  const segNodes = relevantTraces.nodes.filter((n) => n.type === 'segment');

  // Cover the whole draft: traced AI segments keep their encoding, everything else is plain.
  const segments = [];
  let pos = 0;
  for (const s of [...segNodes].sort((a, b) => a.start - b.start)) {
    if (s.start > pos) segments.push({ id: `plain_${pos}`, start: pos, end: s.start, kind: 'plain' });
    const t = segOwner.get(s.id);
    segments.push({ id: s.id, start: s.start, end: s.end, kind: 'ai', traceId: t.id, encoding: enc.get(t.id) });
    pos = s.end;
  }
  if (pos < draft.length) segments.push({ id: `plain_${pos}`, start: pos, end: draft.length, kind: 'plain' });

  const marks = [];
  for (const t of relevantTraces.traces) {
    const segs = t.segmentIds.map((id) => segNodes.find((n) => n.id === id)).sort((a, b) => a.start - b.start);
    if (!segs.length) continue;
    if (t.promptId) marks.push({ id: `PM_${t.id}`, type: 'prompt', traceId: t.id, segmentId: segs[0].id, promptId: t.promptId });
    if (t.originalText) marks.push({ id: `RM_${t.id}`, type: 'revision', traceId: t.id, segmentId: segs[segs.length - 1].id, outputId: t.outputId });
  }

  const nodes = [
    ...segments.map((s) => ({ id: s.id, type: 'segment', ...s })),
    ...relevantTraces.nodes.filter((n) => n.type !== 'segment'),
  ];
  const edges = [...relevantTraces.edges];
  return {
    text: draft,
    segments,
    marks,
    traces: relevantTraces.traces.map((t) => ({ ...t, encoding: enc.get(t.id) })),
    annotations: [],
    nodes,
    edges,
  };
}

/** tool_2 modify: process_schema_1 + annotation_target_1 + rationale_1 -> process_schema_2. */
export function tool2Modify(schema, target, rationale, meta = {}) {
  const start = Math.max(0, Math.min(target.start, target.end));
  const end = Math.min(schema.text.length, Math.max(target.start, target.end));
  if (end <= start) throw new Error('Annotation target is empty');
  const text = String(rationale || '').trim();
  if (!text) throw new Error('Rationale is empty');
  const id = meta.id || `A${schema.annotations.length + 1}_${Date.now().toString(36)}`;
  const annotation = { id, start, end, quote: schema.text.slice(start, end), text, author: meta.author || '', at: meta.at || new Date().toISOString() };
  const overlapping = schema.segments.filter((s) => s.start < end && s.end > start).map((s) => s.id);
  return {
    ...schema,
    annotations: [...schema.annotations, annotation],
    nodes: [...schema.nodes, { id, type: 'annotation', ...annotation }],
    edges: [...schema.edges, ...overlapping.map((sid) => ({ from: id, to: sid, type: 'annotates' }))],
  };
}
