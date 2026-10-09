/**
 * Process-level orchestration: each exported function implements one or more
 * processes of the design, from the human trigger to the final [tool modify].
 */
import type { Edge, XYPosition } from '@xyflow/react';
import { api } from './api';
import { NODE_WIDTH, uid, useStore } from './store';
import { children, pathTo } from './hierarchy';
import type {
  AppNode,
  Canvas,
  GenOp,
  QuestionsNodeData,
  ResponseNodeData,
  TextNode,
  TextNodeData,
  Turn,
} from './types';

const S = () => useStore.getState();
const canvasOf = (cid: string) => S().canvases[cid];
const nodeOf = (cid: string, id: string) => canvasOf(cid)?.nodes.find((n) => n.id === id);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** [tool extract]: the textual content of a node, used as model input. */
export function nodeText(n: AppNode): string {
  switch (n.type) {
    case 'text':
      return n.data.text;
    case 'response': {
      const done = n.data.turns.filter((t) => t.status === 'done');
      return done.length ? done[done.length - 1].response : n.data.turns[0]?.prompt ?? '';
    }
    case 'questions':
      return n.data.questions.join('\n');
    default:
      return '';
  }
}

/** Short title for a node, used as dive_topic. */
export function nodeTitle(n: AppNode): string {
  let t = '';
  if (n.type === 'response') {
    const last = n.data.turns[n.data.turns.length - 1];
    t = last?.abstractions?.summary ?? n.data.turns[0]?.prompt ?? '';
    if (n.data.turns[0]?.prompt && n.data.turns[0].prompt.length <= 80) t = n.data.turns[0].prompt;
  } else if (n.type === 'questions') t = `Questions about ${n.data.about}`;
  else if (n.type === 'text') t = n.data.text;
  t = t.split('\n')[0].trim();
  return t.length > 90 ? `${t.slice(0, 87)}…` : t;
}

function absPos(c: Canvas, n: AppNode): XYPosition {
  if (!n.parentId) return n.position;
  const p = c.nodes.find((m) => m.id === n.parentId);
  return p ? { x: n.position.x + p.position.x, y: n.position.y + p.position.y } : n.position;
}

/** Expected height of nodes whose content is still being generated, so placement reserves room. */
const PENDING_HEIGHT: Record<string, number> = { questions: 400, response: 480, explanation: 380, pending: 120 };

const isPending = (n: AppNode) =>
  n.data.status === 'loading' || (n.type === 'response' && n.data.turns.some((t) => t.status === 'loading'));

/** Matches the widths rendered by TextNode for each origin. */
export const TEXT_WIDTH: Record<string, number> = { explanation: 320, subtopic: 200 };

const sizeOf = (n: AppNode) => {
  const w =
    n.measured?.width ??
    (n.type === 'text' ? TEXT_WIDTH[(n.data as TextNodeData).origin] ?? NODE_WIDTH.text : NODE_WIDTH[n.type ?? 'text']);
  let h = n.measured?.height ?? 100;
  if (isPending(n)) {
    const key = n.type === 'text' ? (n.data as TextNodeData).origin : n.type ?? 'text';
    h = Math.max(h, PENDING_HEIGHT[key] ?? 100);
  }
  return { w, h };
};

/** Finds a free spot of width w at or right of `pos` (simple collision avoidance). */
function freeSpot(c: Canvas, pos: XYPosition, w: number, h = 160, ignore: string[] = []): XYPosition {
  const p = { ...pos };
  for (let i = 0; i < 40; i++) {
    const hit = c.nodes.some((n) => {
      if (n.type === 'group' || ignore.includes(n.id)) return false;
      const a = absPos(c, n);
      const s = sizeOf(n);
      return p.x < a.x + s.w + 20 && p.x + w + 20 > a.x && p.y < a.y + s.h + 20 && p.y + h > a.y;
    });
    if (!hit) return p;
    p.x += w + 40;
  }
  return p;
}

/** Position directly below a source node. */
function belowOf(cid: string, sourceId: string, w: number): XYPosition {
  const c = canvasOf(cid);
  const src = c.nodes.find((n) => n.id === sourceId)!;
  const a = absPos(c, src);
  const s = sizeOf(src);
  return freeSpot(c, { x: a.x + s.w / 2 - w / 2, y: a.y + s.h + 70 }, w);
}

const edge = (source: string, target: string): Edge => ({ id: uid('e'), source, target });

/* ------------------------------------------------------------------ */
/* Process 1: create exploration node                                  */
/* ------------------------------------------------------------------ */

/** [tool modify] canvas_1 -> canvas_2: adds an empty node in editing mode at `pos`. */
export function createNode(cid: string, pos: XYPosition): string {
  const id = uid();
  const node: TextNode = {
    id,
    type: 'text',
    position: pos,
    selected: true,
    data: { text: '', origin: 'user', editing: true },
  };
  S().updateCanvas(cid, (c) => ({ ...c, nodes: [...c.nodes.map((n) => ({ ...n, selected: false }) as AppNode), node] }));
  return id;
}

/** Commits node_text_1 into the canvas (or discards an empty node). */
export function commitNodeText(cid: string, id: string, text: string) {
  if (!text.trim()) {
    S().removeNode(cid, id);
    return;
  }
  S().updateNodeData<TextNode>(cid, id, (d) => ({ ...d, text: text.trim(), editing: false }));
  scheduleTopicUpdate(cid);
}

/* ------------------------------------------------------------------ */
/* Processes 2, 6, 7: prompt, follow-up, abstractions                  */
/* ------------------------------------------------------------------ */

const updTurn = (cid: string, nodeId: string, idx: number, patch: Partial<Turn>) =>
  S().updateNodeData<AppNode & { data: ResponseNodeData }>(cid, nodeId, (d) => ({
    ...d,
    turns: d.turns.map((t, i) => (i === idx ? { ...t, ...patch } : t)),
  }));

/** Process 2: Prompt — node text used directly as prompt_1; model_1 -> response_1 in a new node below. */
export async function runPrompt(cid: string, sourceId: string) {
  const src = nodeOf(cid, sourceId);
  if (!src) return;
  const text = nodeText(src);
  if (!text.trim()) return;
  const id = uid();
  const node: AppNode = {
    id,
    type: 'response',
    position: belowOf(cid, sourceId, NODE_WIDTH.response),
    data: { turns: [{ prompt: text, response: '', status: 'loading' }], level: 'auto' },
  };
  S().addNodes(cid, [node], [edge(sourceId, id)]);
  await generateTurn(cid, id, 0);
}

/** Generates (or regenerates) turn `idx` of a response node: first turn via prompt, later via follow-up. */
export async function generateTurn(cid: string, nodeId: string, idx: number) {
  const n = nodeOf(cid, nodeId);
  if (!n || n.type !== 'response') return;
  const turn = n.data.turns[idx];
  updTurn(cid, nodeId, idx, { status: 'loading', error: undefined, abstractions: undefined, abstractionStatus: undefined });
  try {
    const response =
      idx === 0
        ? (await api.prompt(turn.prompt)).response
        : (
            await api.followup(
              n.data.turns.slice(0, idx).map((t) => ({ prompt: t.prompt, response: t.response })),
              turn.prompt,
            )
          ).response;
    updTurn(cid, nodeId, idx, { response, status: 'done' });
    scheduleTopicUpdate(cid);
    // Process 7 is triggered automatically after every response.
    void runAbstractions(cid, nodeId, idx);
  } catch (e) {
    updTurn(cid, nodeId, idx, { status: 'error', error: errMsg(e) });
  }
}

/** Process 6: follow-up prompt beneath a response; extends the same conversation node (loop). */
export async function runFollowup(cid: string, nodeId: string, followup: string) {
  const n = nodeOf(cid, nodeId);
  if (!n || n.type !== 'response' || !followup.trim()) return;
  const idx = n.data.turns.length;
  S().updateNodeData<AppNode & { data: ResponseNodeData }>(cid, nodeId, (d) => ({
    ...d,
    turns: [...d.turns, { prompt: followup.trim(), response: '', status: 'loading' }],
  }));
  await generateTurn(cid, nodeId, idx);
}

/** Process 7: tool compose + model_2 -> line_summaries*, summary, keywords*. */
export async function runAbstractions(cid: string, nodeId: string, idx: number) {
  const n = nodeOf(cid, nodeId);
  if (!n || n.type !== 'response') return;
  const turn = n.data.turns[idx];
  if (!turn?.response) return;
  updTurn(cid, nodeId, idx, { abstractionStatus: 'loading' });
  try {
    const abstractions = await api.abstractions(turn.response);
    updTurn(cid, nodeId, idx, { abstractions, abstractionStatus: 'done' });
  } catch {
    updTurn(cid, nodeId, idx, { abstractionStatus: 'error' });
  }
}

/* ------------------------------------------------------------------ */
/* Processes 3, 4, 5, 11: Explain / Questions / Subtopics              */
/* ------------------------------------------------------------------ */

/** Invoked from the node toolbar. Explain on an extracted node uses the process 11 prompt. */
export async function runToolbarOp(cid: string, sourceId: string, op: 'explain' | 'questions' | 'subtopics') {
  const src = nodeOf(cid, sourceId);
  if (!src) return;
  const text = nodeText(src);
  if (!text.trim()) return;
  const genOp: GenOp =
    op === 'explain' && src.type === 'text' && src.data.origin === 'extracted' ? 'explain-extracted' : op;

  const id = uid();
  const gen = { op: genOp, text, sourceNodeId: sourceId };
  let node: AppNode;
  if (genOp === 'questions') {
    node = {
      id,
      type: 'questions',
      position: belowOf(cid, sourceId, NODE_WIDTH.questions),
      data: { questions: [], about: text.slice(0, 80), status: 'loading', gen },
    };
  } else {
    node = {
      id,
      type: 'text',
      position: belowOf(cid, sourceId, genOp === 'subtopics' ? NODE_WIDTH.text : 320),
      data: { text: '', origin: genOp === 'subtopics' ? 'pending' : 'explanation', status: 'loading', gen },
    };
  }
  S().addNodes(cid, [node], [edge(sourceId, id)]);
  await fulfil(cid, id);
}

/** Runs (or re-runs) the generative op stored on a node. Also used for Retry / Regenerate. */
export async function fulfil(cid: string, nodeId: string) {
  const n = nodeOf(cid, nodeId);
  if (!n || n.type === 'group' || n.type === 'response' || !n.data.gen) return;
  const gen = n.data.gen;
  S().updateNodeData(cid, nodeId, (d) => ({ ...d, status: 'loading', error: undefined }));
  try {
    switch (gen.op) {
      case 'explain':
      case 'explain-extracted': {
        const { text } = gen.op === 'explain' ? await api.explain(gen.text) : await api.explainExtracted(gen.text);
        S().updateNodeData<TextNode>(cid, nodeId, (d) => ({ ...d, text, status: 'done' }));
        break;
      }
      case 'questions': {
        const { questions } = await api.questions(gen.text);
        S().updateNodeData<AppNode & { data: QuestionsNodeData }>(cid, nodeId, (d) => ({
          ...d,
          questions,
          status: 'done',
        }));
        break;
      }
      case 'subtopics': {
        const { subtopics } = await api.subtopics(gen.text);
        placeSubtopics(cid, nodeId, gen.sourceNodeId, subtopics);
        break;
      }
    }
    scheduleTopicUpdate(cid);
  } catch (e) {
    S().updateNodeData(cid, nodeId, (d) => ({ ...d, status: 'error', error: errMsg(e) }));
  }
}

/** Replaces the pending placeholder with one text node per subtopic, fanned out below the source. */
function placeSubtopics(cid: string, placeholderId: string, sourceId: string | undefined, terms: string[]) {
  const c = canvasOf(cid);
  const ph = c.nodes.find((n) => n.id === placeholderId)!;
  const base = absPos(c, ph);
  const w = 200;
  const cols = 3;
  const nodes: AppNode[] = [];
  terms.forEach((t, i) => {
    // Rows of three below the placeholder; each node is collision-checked against what is already there.
    const want = { x: base.x + (i % cols) * (w + 30), y: base.y + Math.floor(i / cols) * 100 };
    const probe = { ...c, nodes: [...c.nodes, ...nodes] };
    nodes.push({
      id: uid(),
      type: 'text',
      position: freeSpot(probe, want, w, 70, [placeholderId]),
      data: { text: t, origin: 'subtopic' },
    });
  });
  const edges = sourceId ? nodes.map((n) => edge(sourceId, n.id)) : [];
  S().removeNode(cid, placeholderId);
  S().addNodes(cid, nodes, edges);
}

/* ------------------------------------------------------------------ */
/* Process 10: extract text into node                                  */
/* ------------------------------------------------------------------ */

/** text_span_1 -> extracted_text_1 -> canvas_7. `pos` is the drop position, otherwise beside the response. */
export function extractText(cid: string, responseId: string, text: string, pos?: XYPosition): string | undefined {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return;
  const c = canvasOf(cid);
  const src = c.nodes.find((n) => n.id === responseId);
  if (!src) return;
  let p = pos;
  if (!p) {
    const a = absPos(c, src);
    p = freeSpot(c, { x: a.x + sizeOf(src).w + 60, y: a.y }, NODE_WIDTH.text, 100);
  }
  const id = uid();
  S().addNodes(
    cid,
    [{ id, type: 'text', position: p, data: { text: t, origin: 'extracted' } }],
    [{ ...edge(responseId, id), style: { strokeDasharray: '4 4' } }],
  );
  scheduleTopicUpdate(cid);
  return id;
}

/* ------------------------------------------------------------------ */
/* Process 14: update canvas topic (debounced on new information)      */
/* ------------------------------------------------------------------ */

const topicTimers = new Map<string, ReturnType<typeof setTimeout>>();
const topicSeq = new Map<string, number>();

export function scheduleTopicUpdate(cid: string, delay = 2500) {
  clearTimeout(topicTimers.get(cid));
  topicTimers.set(
    cid,
    setTimeout(() => void updateCanvasTopic(cid), delay),
  );
}

export async function updateCanvasTopic(cid: string) {
  const c = canvasOf(cid);
  if (!c) return;
  // [tool extract] canvas -> canvas_texts*
  const texts = c.nodes
    .filter((n) => n.type !== 'group' && !(n.data as TextNodeData).editing && (n.data as TextNodeData).status !== 'loading')
    .map(nodeText)
    .filter((t) => t.trim());
  if (!texts.length) return;
  const seq = (topicSeq.get(cid) ?? 0) + 1;
  topicSeq.set(cid, seq);
  S().setTopic(cid, c.topic, 'loading');
  try {
    const { topic } = await api.canvasTopic(texts);
    // [tool assign] — only the latest request wins.
    if (topicSeq.get(cid) === seq) S().setTopic(cid, topic, 'done');
  } catch {
    if (topicSeq.get(cid) === seq) S().setTopic(cid, canvasOf(cid)?.topic ?? c.topic, 'error');
  }
}

/* ------------------------------------------------------------------ */
/* Process 15: semantic dive                                           */
/* ------------------------------------------------------------------ */

/** Double-click a node: it becomes a portal to a new child canvas populated with model_2 subtopics. */
export async function semanticDive(cid: string, nodeId: string) {
  const n = nodeOf(cid, nodeId);
  if (!n || n.type === 'group') return;
  if (n.data.portalTo && canvasOf(n.data.portalTo as string)) {
    S().setActive(n.data.portalTo as string);
    return;
  }
  // [tool extract] dive_node -> dive_topic
  const diveTopic = nodeTitle(n);
  if (!diveTopic) return;
  // [tool modify] canvas -> canvas_11 (portal), hierarchy_2, child_canvas_1
  const childId = S().createChildCanvas(cid, diveTopic, true);
  S().updateNodeData(cid, nodeId, (d) => ({ ...d, portalTo: childId }));
  S().setActive(childId);
  await populateDive(childId, diveTopic);
}

/** compose + model_2 + modify: child_canvas_1 -> child_canvas_2. */
export async function populateDive(childId: string, diveTopic: string) {
  const c = canvasOf(childId);
  const root = c.nodes.find((n) => n.type === 'text' && n.data.origin === 'topic');
  const phId = uid();
  S().addNodes(
    childId,
    [
      {
        id: phId,
        type: 'text',
        position: { x: 0, y: 160 },
        data: { text: '', origin: 'pending', status: 'loading', diveTopic },
      },
    ],
    root ? [edge(root.id, phId)] : [],
  );
  try {
    const { subtopics } = await api.diveSubtopics(diveTopic);
    placeSubtopics(childId, phId, root?.id, subtopics);
    scheduleTopicUpdate(childId);
  } catch (e) {
    S().updateNodeData(childId, phId, (d) => ({ ...d, status: 'error', error: errMsg(e) }));
  }
}

/** Retry for a failed dive placeholder. */
export async function retryDive(cid: string, placeholderId: string) {
  const n = nodeOf(cid, placeholderId);
  const topic = n?.data.diveTopic as string | undefined;
  if (!topic) return;
  S().removeNode(cid, placeholderId);
  await populateDive(cid, topic);
}

/* ------------------------------------------------------------------ */
/* Process 17: generated subtopic canvas                               */
/* ------------------------------------------------------------------ */

export async function createGeneratedSubtopic(parentId: string): Promise<string> {
  const s = S();
  const parent = s.canvases[parentId];
  const existing = children(s.canvases, parentId).map((c) => c.topic);
  const ancestors = pathTo(s.canvases, parentId).slice(0, -1).map((c) => c.topic);
  const { topic } = await api.hierarchySubtopic(parent.topic, existing, ancestors);
  return S().createChildCanvas(parentId, topic, true);
}
