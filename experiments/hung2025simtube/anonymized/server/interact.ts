// Processes 2 and 3: human-driven exploration of the question map (r20).
import type { Project } from '../shared/types.ts';
import { callModel } from './model.ts';
import { addChild, addRoot, fmtTime, graphOutline } from './tools.ts';

const SYSTEM =
  'You answer questions about a video for a viewer who is exploring a question map of it. Ground your answer in the video summary ' +
  'and the existing map; cite moments as [m:ss] when the map gives times, and say plainly when the video does not cover something. ' +
  'Answer in 2-5 sentences.';

function context(p: Project) {
  return (
    `VIDEO\ntitle: ${p.metadata.title}\nchannel: ${p.metadata.channel}\nduration: ${fmtTime(p.duration)}\n\n` +
    `SUMMARY\n${p.summary}\n\nQUESTION MAP\n${graphOutline(p.graph!)}`
  );
}

const validateAnswer = (v: unknown) => {
  const a = (v as { answer?: unknown })?.answer;
  if (typeof a !== 'string' || a.trim().length < 5) throw new Error('reply must be {"answer": "<text>"}');
  return a.trim();
};

function pushVersion(p: Project) {
  p.graphVersions = [...(p.graphVersions ?? []), p.graph!];
}

/** Process 2: r20 + r21 (selected node) + r22 (follow-up) + r10 + r2 → r23 → r20. */
export async function answerFollowUp(p: Project, nodeId: string, followUp: string) {
  const node = p.graph!.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error('selected node not found');
  const selected = `${node.label}\n${node.body}`; // r21
  const answer = await callModel({
    role: 'model_5',
    system: SYSTEM,
    prompt: `${context(p)}\n\nSELECTED NODE [${node.id}]\n${selected}\n\nTHE VIEWER'S FOLLOW-UP ON THIS NODE\n${followUp}\n\nReturn JSON: {"answer": "<answer>"}`,
    validate: validateAnswer,
  }); // r23
  pushVersion(p);
  p.graph = addChild(p.graph!, node.id, followUp, answer);
  return p.graph;
}

/** Process 3: r20_1 + r24 (new question) + r10 + r2 → r25 → r20_2. */
export async function answerQuestion(p: Project, question: string) {
  const answer = await callModel({
    role: 'model_5',
    system: SYSTEM,
    prompt: `${context(p)}\n\nTHE VIEWER'S NEW QUESTION ABOUT THE VIDEO\n${question}\n\nReturn JSON: {"answer": "<answer>"}`,
    validate: validateAnswer,
  }); // r25
  pushVersion(p);
  p.graph = addRoot(p.graph!, question, answer);
  return p.graph;
}
