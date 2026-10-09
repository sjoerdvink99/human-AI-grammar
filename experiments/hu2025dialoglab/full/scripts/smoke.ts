// End-to-end smoke test against a running backend: node scripts/smoke.ts [baseUrl]
import { composeConversationDesign } from '../src/authoring/compose';
import { demoDraft } from '../src/seed';
import { Orchestrator, estimateDurationMs, type ModelPort } from '../src/simulation/orchestrator';
import { analyzeRun } from '../src/analytics/analyze';
import { composeAnalysisPrompt } from '../src/analytics/VerifyView';

const base = process.argv[2] ?? 'http://localhost:8787';
const call = async (op: string, prompt: string, speakerName?: string) => {
  const r = await fetch(`${base}/api/model/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, speakerName }) });
  const b = await r.json();
  if (!r.ok) throw new Error(b.error);
  return b.output;
};
const model: ModelPort = { text: (op, p, n) => call(op, p, n), candidates: (p) => call('candidate_messages', p) };
const design = composeConversationDesign(demoDraft());
const o = new Orchestrator(design, model, async (t) => estimateDurationMs(t), {
  mode: 'autonomous', maxTurns: 4, autonomyRules: { mode: 'fixed', everyNTurns: 2, probability: 0, allowedTypes: ['question'] },
});
await o.start();
for (const e of o.transcript) console.log(`[${e.kind}] ${e.speakerName}: ${e.text}`);
const a = analyzeRun({ id: 'smoke', name: 'smoke', designId: design.id, designVersion: 1, designTitle: design.title, mode: 'autonomous', createdAt: '', transcript: o.transcript, participants: [] });
console.log('balance', a.metrics.participationBalance.toFixed(2), 'events', a.metrics.eventCounts);
console.log('ANSWER:', await call('analysis_answer', composeAnalysisPrompt([a], 'Who dominated, and did the interjection change anything?')));
