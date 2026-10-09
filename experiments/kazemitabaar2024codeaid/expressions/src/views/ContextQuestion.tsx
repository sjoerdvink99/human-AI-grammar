// v2: process 6.   v1: process 16.
import { useState } from 'react';
import type { ContextV2Result, Version } from '../../shared/types.ts';
import { CodeInput } from '../components/CodeInput.tsx';
import { FunctionDocs } from '../components/FunctionDocs.tsx';
import { LineExplainer } from '../components/LineExplainer.tsx';
import { ErrorBox, Markdown, Spinner, post, useAsync } from '../lib.tsx';
import { Empty } from './GeneralQuestion.tsx';

export function ContextQuestion({ version }: { version: Version }) {
  const [code, setCode] = useState(''); // context_code
  const [question, setQuestion] = useState(''); // context_question
  const v2 = useAsync((c: string, q: string) => post<ContextV2Result>('/api/v2/context', { code: c, question: q }));
  const v1 = useAsync((c: string, q: string) => post<{ answer: string }>('/api/v1/context', { code: c, question: q }));
  const current = version === 'v2' ? v2 : v1;
  const submit = () => code.trim() && question.trim() && current.run(code, question);

  return (
    <div className="mode">
      <section className="input-panel">
        <label>Your code</label>
        <CodeInput value={code} onChange={setCode} rows={14} placeholder="Paste the relevant part of your C code…" />
        <label htmlFor="cq">Your question about this code</label>
        <textarea id="cq" rows={3} value={question} placeholder="e.g. Why does my loop never stop?" onChange={(e) => setQuestion(e.target.value)} />
        <div className="row"><span /><button className="primary" disabled={current.loading || !code.trim() || !question.trim()} onClick={submit}>Ask</button></div>
      </section>
      <section className="output-panel">
        {current.loading && <Spinner label="Reading your code…" />}
        <ErrorBox error={current.error} onRetry={current.rerun} />
        {!current.data && !current.loading && !current.error && <Empty text="The answer appears here." />}
        {version === 'v2' && v2.data && (
          <>
            <Markdown text={v2.data.answer} />
            {v2.data.explanations.length > 0 && <LineExplainer title="Pseudocode" kind="pseudocode" lines={v2.data.explanations} />}
            <FunctionDocs functionNames={v2.data.functionNames} />
            <div className="row"><span /><button className="link" onClick={v2.rerun}>Regenerate</button></div>
          </>
        )}
        {version === 'v1' && v1.data && (
          <>
            <Markdown text={v1.data.answer} />
            <div className="row"><span /><button className="link" onClick={v1.rerun}>Regenerate</button></div>
          </>
        )}
      </section>
    </div>
  );
}
