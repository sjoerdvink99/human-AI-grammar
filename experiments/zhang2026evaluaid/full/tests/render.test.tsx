// Smoke test: every view renders against a mapped state without throwing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renderToString } from 'react-dom/server';
import { parseRubric } from '../shared/rubricParse.ts';
import { splitSentences } from '../shared/similarity.ts';
import { emptyState } from '../server/store.ts';
import SetupView from '../src/components/SetupView.tsx';
import EssayView from '../src/components/EssayView.tsx';
import RubricPanel from '../src/components/RubricPanel.tsx';
import GradingCanvas from '../src/components/GradingCanvas.tsx';
import ScoresPanel from '../src/components/ScoresPanel.tsx';
import FeedbackPanel from '../src/components/FeedbackPanel.tsx';
import ComparisonPanel from '../src/components/ComparisonPanel.tsx';

const text = 'I argue X. Because Y.\n\nSome say Z. But W.';
const state = {
  ...emptyState(),
  rubric: parseRubric(fs.readFileSync('samples/rubric.md', 'utf8')),
  essays: [
    { id: 'e1', title: 'A', student: 'a', text, sentences: splitSentences(text) },
    { id: 'e2', title: 'B', student: 'b', text, sentences: splitSentences(text) },
  ],
  considerations: [{ id: 'q1', criterionId: 'c1', question: 'Where is the thesis?' }],
  evidenceSpans: [{ essayId: 'e1', considerationId: 'q1', sentenceIndex: 0, text: 'I argue X.', rationale: 'thesis' }],
  baselineEssayId: 'e2',
  similarityScores: [{ essayId: 'e1', score: 0.8 }, { essayId: 'e2', score: 1 }],
  comparisons: [{ essayId: 'e1', baselineId: 'e2', summary: 'S', strengths: ['s'], weaknesses: ['w'], createdAt: '' }],
  scores: { e1: { c1: 3 } },
};
const noop = () => {};
const run = async () => undefined;

test('views render', () => {
  const essay = state.essays[0];
  const html = [
    renderToString(<SetupView state={state} run={run} onStartGrading={noop} />),
    renderToString(<EssayView state={state} essay={essay} activeConsiderationId="q1" onSelectConsideration={noop} onSetBaseline={noop} benchmarking={false} onAddSnippet={noop} essaySnippets={[]} />),
    renderToString(<RubricPanel state={state} essayId="e1" activeConsiderationId="q1" onSelectConsideration={noop} rubricSnippets={[]} onToggleRubricSnippet={noop} />),
    renderToString(<GradingCanvas state={state} currentEssayId="e1" busy={false} onOpen={noop} onClearBaseline={noop} />),
    renderToString(<ScoresPanel state={state} essay={essay} run={run} />),
    renderToString(<FeedbackPanel state={state} essay={essay} run={run} essaySnippets={['I argue X.']} setEssaySnippets={noop} rubricSnippets={[]} setRubricSnippets={noop} onOpenRubric={noop} />),
    renderToString(<ComparisonPanel state={state} essay={essay} benchmarking={false} />),
  ].join('');
  assert.match(html, /sent hit/);
  assert.match(html, /Strengths relative to baseline/);
  assert.match(html, /circle/);
});
