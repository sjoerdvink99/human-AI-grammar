// tool_2: trace aggregation and annotation tool.
//   process 2: [tool_2 select], [tool_2 assign], [tool_2 compose]
//   process 5: [tool_2 modify]
import type {
  DocumentRecord,
  EditorHistory,
  FeedbackLabel,
  Mark,
  ProcessSchema,
  ReaderRole,
  Trace,
} from '../shared/types.js';

/** [tool_2 select]: draft_2 + editor_history_1 + reader_role_1 -> relevant_traces_1 */
export function selectRelevantTraces(history: EditorHistory, doc: DocumentRecord, role: ReaderRole): Trace[] {
  const byInteraction = new Map<string, typeof history.nodes>();
  for (const n of history.nodes) {
    if (!byInteraction.has(n.interactionId)) byInteraction.set(n.interactionId, []);
    byInteraction.get(n.interactionId)!.push(n);
  }
  const traces: Trace[] = [];
  for (const it of doc.interactions) {
    const nodes = byInteraction.get(it.id) ?? [];
    const outputs = nodes.filter((n) => n.kind === 'ai_output');
    if (!outputs.length) continue;
    const passageNode = nodes.find((n) => n.kind === 'passage');
    const present = passageNode?.status === 'present';
    const passage = present ? history.passages.find((p) => p.interactionId === it.id) : undefined;
    const inserted = outputs.find((o) => o.status === 'inserted');
    const earlier = outputs.filter((o) => o.status === 'superseded').map((o) => o.text);
    const discarded = outputs.filter((o) => o.status === 'discarded' || o.status === 'pending').map((o) => o.text);
    if (inserted && !present) discarded.push(passageNode?.text ?? inserted.text);
    const versions = nodes.filter((n) => n.kind === 'passage_version').map((n) => n.text);

    if (role === 'general_reader') {
      // AI contributions in the final text and the prompts behind them; nothing about the process
      if (!present) continue;
      traces.push({ id: it.id, prompt: it.prompt, passage, earlierGenerations: [], discarded: [], passageVersions: [], anchorBefore: it.anchorBefore, rationale: it.rationale?.text });
    } else if (role === 'academic_reviewer') {
      // provenance of the submitted text: what is AI, how much it was revised, what it replaced
      if (!present) continue;
      traces.push({
        id: it.id, prompt: it.prompt, passage, insertedOutput: inserted?.text, changed: passageNode?.changed,
        earlierGenerations: earlier, discarded: [], passageVersions: [], anchorBefore: it.anchorBefore, rationale: it.rationale?.text,
      });
    } else {
      // teacher: the whole learning process, including rejected suggestions and pure feedback requests
      traces.push({
        id: it.id, prompt: it.prompt, passage, insertedOutput: inserted?.text, changed: present ? passageNode?.changed : undefined,
        earlierGenerations: earlier, discarded, passageVersions: versions.length > 1 ? versions.slice(0, -1) : [],
        anchorBefore: it.anchorBefore, rationale: it.rationale?.text,
      });
    }
  }
  return traces;
}

/** [tool_2 assign]: relevant_traces_1 (+ feedback_labels_1) -> encoding_labels_1* */
export function assignEncodings(traces: Trace[], role: ReaderRole): Mark[] {
  const marks: Mark[] = [];
  for (const t of traces) {
    if (t.passage) {
      const layers = role === 'general_reader' ? 1 : Math.min(4, 1 + t.earlierGenerations.length + (t.passageVersions.length ? 1 : 0));
      marks.push({ id: `${t.id}:tape`, type: 'masking_tape', traceId: t.id, layers });
      if (role !== 'general_reader' && (t.changed ?? 0) > 0) {
        // any human revision is visible; intensity grows with the share of changed words
        marks.push({ id: `${t.id}:smudge`, type: 'smudge', traceId: t.id, intensity: Math.max(0.15, t.changed ?? 0) });
      }
    }
    marks.push({ id: `${t.id}:crumbs`, type: 'eraser_crumbs', traceId: t.id });
    if (t.discarded.length) marks.push({ id: `${t.id}:glue`, type: 'residual_glue', traceId: t.id });
  }
  return marks;
}

function findAnchor(paragraphs: string[], before: string): { paragraph: number; offset: number } | null {
  if (!before.trim()) return paragraphs.length ? { paragraph: 0, offset: 0 } : null;
  for (const len of [60, 30, 15]) {
    const probe = before.slice(-len);
    if (probe.length < Math.min(len, before.length)) continue;
    for (let i = 0; i < paragraphs.length; i++) {
      const at = paragraphs[i].lastIndexOf(probe);
      if (at >= 0) return { paragraph: i, offset: at + probe.length };
    }
  }
  return null;
}

/** [tool_2 compose]: draft_2 + relevant_traces_1 + encoding_labels_1* -> process_schema_1 */
export function composeSchema(
  doc: DocumentRecord,
  history: EditorHistory,
  role: ReaderRole,
  traces: Trace[],
  marks: Mark[],
  labels: Record<string, FeedbackLabel>,
): ProcessSchema {
  const shown = new Set(traces.map((t) => t.id));
  const paragraphs: ProcessSchema['paragraphs'] = history.paragraphs.map((text, index) => {
    const segments: { text: string; traceId?: string }[] = [];
    let pos = 0;
    for (const p of history.passages.filter((p) => p.paragraph === index && shown.has(p.interactionId))) {
      if (p.start > pos) segments.push({ text: text.slice(pos, p.start) });
      segments.push({ text: text.slice(p.start, p.end), traceId: p.interactionId });
      pos = p.end;
    }
    if (pos < text.length || !segments.length) segments.push({ text: text.slice(pos) });
    return { index, segments, anchors: [] };
  });
  const margin: string[] = [];
  for (const t of traces) {
    if (t.passage) continue;
    const a = findAnchor(history.paragraphs, t.anchorBefore);
    if (a) paragraphs[a.paragraph].anchors.push({ offset: a.offset, traceId: t.id });
    else margin.push(t.id);
  }
  const traceMap: ProcessSchema['traces'] = {};
  for (const t of traces) {
    traceMap[t.id] = {
      id: t.id,
      prompt: t.prompt,
      feedbackLabel: labels[t.id],
      rationale: t.rationale,
      originalOutput: t.insertedOutput && (t.changed ?? 0) > 0 ? t.insertedOutput : undefined,
      earlierGenerations: t.earlierGenerations,
      discarded: t.discarded,
      passageVersions: t.passageVersions,
      marks: marks.filter((m) => m.traceId === t.id),
    };
  }
  const labelCounts: ProcessSchema['summary']['labelCounts'] = {};
  for (const l of Object.values(labels)) labelCounts[l] = (labelCounts[l] ?? 0) + 1;
  return {
    docId: doc.id,
    title: doc.title,
    role,
    version: 1,
    generatedAt: new Date().toISOString(),
    summary: {
      aiShare: history.stats.chars ? Math.round((history.stats.aiChars / history.stats.chars) * 100) / 100 : 0,
      tracesShown: traces.length,
      prompts: traces.length,
      discarded: traces.reduce((n, t) => n + t.discarded.length, 0),
      labelCounts,
    },
    paragraphs,
    traces: traceMap,
    margin,
  };
}

/** Process 5, [tool_2 modify]: process_schema_1 + annotation_target_1 + rationale_1 -> process_schema_2 */
export function modifySchemaWithRationale(schema: ProcessSchema, traceId: string, rationale: string): ProcessSchema {
  const trace = schema.traces[traceId];
  if (!trace) throw new Error(`unknown trace ${traceId}`);
  return {
    ...schema,
    version: schema.version + 1,
    traces: { ...schema.traces, [traceId]: { ...trace, rationale: rationale.trim() || undefined } },
  };
}
