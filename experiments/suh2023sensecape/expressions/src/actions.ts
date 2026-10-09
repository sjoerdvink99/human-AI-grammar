// The design's processes that involve model steps or multi-step tool logic.
// Each function is named after the process it implements.
import { runModel } from './api';
import { canvasOf, nodeOf, useStore } from './store';
import type { Exchange } from './types';
import { canvasTexts, childrenOf, newId, nodeTopic, placeChildren, rootOf, splitParagraphs } from './tools';

const st = () => useStore.getState();
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

const patchExchange = (cid: string, nid: string, exId: string, patch: Partial<Exchange>) =>
  st().updateNodeData(cid, nid, (d) => ({ thread: d.thread.map((ex) => (ex.id === exId ? { ...ex, ...patch } : ex)) }));

/** Process 2: select node -> extract prompt -> [model_1 generate]~ response -> modify canvas. Also used for "Regenerate". */
export async function askNode(cid: string, nid: string) {
  const node = nodeOf(cid, nid);
  if (!node) return;
  const prompt = nodeTopic(node);
  if (!prompt) return st().updateNodeData(cid, nid, { error: 'Write something in the node first.' });
  const ex: Exchange = { id: newId('x'), prompt, status: 'loading' };
  st().updateNodeData(cid, nid, (d) => ({ error: null, thread: d.thread.length ? [{ ...ex, id: d.thread[0].id }, ...d.thread.slice(1)] : [ex] }));
  const exId = nodeOf(cid, nid)!.data.thread[0].id;
  try {
    const canvas = canvasOf(cid);
    const { answer } = await runModel<{ answer: string }>('answer', {
      text: prompt,
      canvasTopic: canvas.topicSource !== 'none' ? canvas.topic : '',
    });
    patchExchange(cid, nid, exId, { answer, status: 'ready', error: undefined, abstractions: undefined });
    void abstractResponse(cid, nid, exId);
    void nameCanvas(cid);
  } catch (e) {
    patchExchange(cid, nid, exId, { status: 'error', error: msg(e) });
  }
}

/** Process 6: human specifies follow-up -> [model_1 generate]~ -> appended to the node's thread (loop; earlier rounds kept). */
export async function askFollowup(cid: string, nid: string, question: string, retryId?: string) {
  const node = nodeOf(cid, nid);
  if (!node || !question.trim()) return;
  const exId = retryId ?? newId('x');
  if (retryId) patchExchange(cid, nid, exId, { status: 'loading', error: undefined });
  else st().updateNodeData(cid, nid, (d) => ({ thread: [...d.thread, { id: exId, prompt: question.trim(), status: 'loading' }] }));
  const thread = nodeOf(cid, nid)!.data.thread;
  const prior = thread.slice(0, thread.findIndex((x) => x.id === exId)).filter((x) => x.answer);
  try {
    const { answer } = await runModel<{ answer: string }>('followup', { thread: prior, question: question.trim() });
    patchExchange(cid, nid, exId, { answer, status: 'ready' });
    void abstractResponse(cid, nid, exId);
    void nameCanvas(cid);
  } catch (e) {
    patchExchange(cid, nid, exId, { status: 'error', error: msg(e) });
  }
}

/** Process 7: [tool compose] abstraction_prompts* -> [model_2 generate]~ line_summaries*, summary, keywords*. Runs automatically after each response. */
export async function abstractResponse(cid: string, nid: string, exId: string) {
  const ex = nodeOf(cid, nid)?.data.thread.find((x) => x.id === exId);
  if (!ex?.answer) return;
  const text = ex.answer;
  const lines = splitParagraphs(text);
  patchExchange(cid, nid, exId, { abstractions: { status: 'loading' } });
  try {
    const [l, s, k] = await Promise.all([
      runModel<{ lineSummaries: string[] }>('lineSummaries', { lines }),
      runModel<{ summary: string }>('summary', { text }),
      runModel<{ keywords: string[] }>('keywords', { text }),
    ]);
    // discard if the response was regenerated meanwhile
    if (nodeOf(cid, nid)?.data.thread.find((x) => x.id === exId)?.answer !== text) return;
    patchExchange(cid, nid, exId, { abstractions: { status: 'ready', lineSummaries: l.lineSummaries, summary: s.summary, keywords: k.keywords } });
  } catch (e) {
    patchExchange(cid, nid, exId, { abstractions: { status: 'error', error: msg(e) } });
  }
}

/** Processes 3 and 11: select node -> compose explanation prompt -> [model_1 generate]~ explanation -> new linked node. */
export async function explainNode(cid: string, nid: string) {
  const node = nodeOf(cid, nid);
  if (!node) return;
  const text = nodeTopic(node);
  if (!text) return;
  st().updateNodeData(cid, nid, { busy: 'Explaining…', error: null });
  try {
    let explanation: string;
    if (node.data.origin === 'extracted') {
      // Process 11: extracted_text + its source on the canvas
      const src = node.data.sourceNodeId ? nodeOf(cid, node.data.sourceNodeId) : undefined;
      const sourceText = src?.data.thread.map((x) => x.answer ?? '').join('\n\n') ?? '';
      ({ explanation } = await runModel<{ explanation: string }>('explainExtracted', { text, sourceText }));
    } else {
      ({ explanation } = await runModel<{ explanation: string }>('explain', { text, canvasTopic: topicContext(cid) }));
    }
    addLinked(cid, nid, [explanation], 'explanation', 'explains', 180);
    st().updateNodeData(cid, nid, { busy: null });
  } catch (e) {
    st().updateNodeData(cid, nid, { busy: null, error: msg(e) });
  }
}

/** Process 4: select -> compose -> [model_2 generate]~ questions* -> new question nodes. */
export async function questionsFor(cid: string, nid: string) {
  const node = nodeOf(cid, nid);
  const text = node && nodeContext(node);
  if (!text) return;
  st().updateNodeData(cid, nid, { busy: 'Generating questions…', error: null });
  try {
    const { questions } = await runModel<{ questions: string[] }>('questions', { text, canvasTopic: topicContext(cid) });
    addLinked(cid, nid, questions, 'question', 'question', 80);
    st().updateNodeData(cid, nid, { busy: null });
  } catch (e) {
    st().updateNodeData(cid, nid, { busy: null, error: msg(e) });
  }
}

/** Process 5: select -> compose -> [model_2 generate]~ subtopics* -> new subtopic nodes. */
export async function subtopicsFor(cid: string, nid: string) {
  const node = nodeOf(cid, nid);
  const text = node && nodeTopic(node);
  if (!text) return;
  st().updateNodeData(cid, nid, { busy: 'Generating subtopics…', error: null });
  try {
    const { subtopics } = await runModel<{ subtopics: string[] }>('subtopics', { text, canvasTopic: topicContext(cid) });
    addLinked(cid, nid, subtopics, 'subtopic', 'subtopic', 56);
    st().updateNodeData(cid, nid, { busy: null });
  } catch (e) {
    st().updateNodeData(cid, nid, { busy: null, error: msg(e) });
  }
}

/** Process 10: select text span -> extract -> new node linked to its source. */
export function extractSpan(cid: string, nid: string, span: string) {
  const text = span.trim();
  if (!text) return;
  addLinked(cid, nid, [text], 'extracted', 'extracted', 70, { sourceNodeId: nid });
}

/** Process 14: extract canvas texts -> [model_2 generate]~ canvas_topic -> assign. Automatic after responses unless the user named the canvas. */
export async function nameCanvas(cid: string, force = false) {
  const c = canvasOf(cid);
  if (!c || c.topicBusy || (!force && c.topicSource === 'user')) return;
  const texts = canvasTexts(c);
  if (!texts.length) return;
  st().patchCanvas(cid, { topicBusy: true });
  try {
    const { topic } = await runModel<{ topic: string }>('canvasTopic', { texts });
    const now = canvasOf(cid);
    if (now && (force || now.topicSource !== 'user')) st().patchCanvas(cid, { topic, topicSource: 'model' });
  } catch (e) {
    console.warn('canvas topic failed', e);
  } finally {
    st().patchCanvas(cid, { topicBusy: false });
  }
}

/** Process 15: select node -> extract dive_topic -> create child canvas in hierarchy -> [model_2 generate]~ subtopics -> fill child canvas. */
export async function diveIn(cid: string, nid: string) {
  const node = nodeOf(cid, nid);
  if (!node) return;
  if (node.data.childCanvasId && canvasOf(node.data.childCanvasId)) return st().setActive(node.data.childCanvasId);
  const topic = nodeTopic(node);
  if (!topic) return;
  const childId = st().createCanvas({ topic: shortTitle(topic), topicSource: 'user', parentId: cid, seedText: topic });
  st().updateNodeData(cid, nid, { childCanvasId: childId });
  st().setActive(childId);
  const root = canvasOf(childId).nodes[0];
  await subtopicsFor(childId, root.id);
}

/** Process 17: select parent in hierarchy -> compose -> [model_2 generate]~ generated_topic -> new child canvas. */
export async function generateChildCanvas(parentId: string) {
  const parent = canvasOf(parentId);
  if (!parent) return;
  st().patchCanvas(parentId, { topicBusy: true });
  try {
    const existing = childrenOf(st().canvases, parentId).map((c) => c.topic);
    const { topic } = await runModel<{ topic: string }>('hierarchySubtopic', { parentTopic: parent.topic, existing });
    return st().createCanvas({ topic, topicSource: 'user', parentId, seedText: topic });
  } finally {
    st().patchCanvas(parentId, { topicBusy: false });
  }
}

/** Process 16: select parent + specify topic -> new child canvas. */
export const addChildCanvas = (parentId: string, topic: string) =>
  st().createCanvas({ topic: topic.trim(), topicSource: 'user', parentId, seedText: topic.trim() });

/** Process 18: specify broad topic -> new parent canvas above the root of the active branch. */
export function addParentCanvas(topic: string) {
  const s = st();
  const root = rootOf(s.canvases, s.activeId);
  const pid = s.createCanvas({ topic: topic.trim(), topicSource: 'user', parentId: null, seedText: topic.trim() });
  s.setParent(root, pid);
  return pid;
}

/** Process 19: specify topic -> independent root canvas. */
export const addIndependentCanvas = (topic: string) =>
  st().createCanvas({ topic: topic.trim(), topicSource: 'user', parentId: null, seedText: topic.trim() });

/** Process 20: specify common topic -> one parent for all current root canvases. */
export function addCommonParent(topic: string) {
  const s = st();
  const roots = childrenOf(s.canvases, null);
  const pid = s.createCanvas({ topic: topic.trim(), topicSource: 'user', parentId: null, seedText: topic.trim() });
  for (const r of roots) s.setParent(r.id, pid);
  return pid;
}

// ---- helpers ----

function topicContext(cid: string) {
  const c = canvasOf(cid);
  return c && c.topicSource !== 'none' ? c.topic : '';
}

/** For questions: a node's text plus its latest answer, if any. */
function nodeContext(node: NonNullable<ReturnType<typeof nodeOf>>) {
  const last = [...node.data.thread].reverse().find((x) => x.answer);
  const t = nodeTopic(node);
  return last ? `${t}\n\nAnswer so far: ${last.answer}` : t;
}

function shortTitle(t: string) {
  const one = t.split('\n')[0];
  return one.length > 60 ? `${one.slice(0, 57)}…` : one;
}

function addLinked(cid: string, nid: string, texts: string[], origin: 'question' | 'subtopic' | 'explanation' | 'extracted', label: string, itemH: number, extra: { sourceNodeId?: string } = {}) {
  const c = canvasOf(cid);
  const parent = c?.nodes.find((n) => n.id === nid);
  if (!c || !parent) return;
  const pos = placeChildren(parent, c.nodes, texts.length, itemH);
  texts.forEach((text, i) => {
    const id = st().addNode(cid, pos[i], { text, origin, ...extra });
    st().addEdge(cid, nid, id, label);
  });
}
