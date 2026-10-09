// v2: processes 1 → 2 → 3, 1 → 4 → 5, 12, 13, 14.   v1: processes 15 → 20/21/22, 23.
import { useState } from 'react';
import type { GeneralV1Result, GeneralV2Result, PseudocodeResult, Thread, Version } from '../../shared/types.ts';
import { FunctionDocs } from '../components/FunctionDocs.tsx';
import { KeywordAnswer } from '../components/KeywordAnswer.tsx';
import { LineExplainer } from '../components/LineExplainer.tsx';
import { ThreadView } from '../components/ThreadView.tsx';
import { ErrorBox, Spinner, post, useAsync } from '../lib.tsx';

export function GeneralQuestion({ version }: { version: Version }) {
  const [question, setQuestion] = useState(''); // general_question
  const [thread, setThread] = useState<Thread | null>(null); // general_thread
  const v2 = useAsync((q: string) => post<GeneralV2Result>('/api/v2/general', { question: q }));
  const v1 = useAsync((q: string) => post<GeneralV1Result>('/api/v1/general', { question: q }));
  const pseudo = useAsync((token: string) => post<PseudocodeResult>('/api/v2/pseudocode', { codeToken: token })); // process 2
  const current = version === 'v2' ? v2 : v1;

  async function submit() {
    if (!question.trim()) return;
    setThread(null);
    pseudo.reset();
    if (version === 'v2') {
      const r = await v2.run(question);
      if (r) {
        setThread(r.thread);
        if (r.codeToken) pseudo.run(r.codeToken); // process 2 continues automatically from process 1
      }
    } else {
      const r = await v1.run(question);
      if (r) setThread(r.thread);
    }
  }

  return (
    <div className="mode">
      <section className="input-panel">
        <label htmlFor="gq">Ask a general question about C programming</label>
        <textarea id="gq" rows={5} value={question} placeholder="e.g. What is the difference between malloc and calloc?"
          onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(); }} />
        <div className="row"><span className="hint">⌘/Ctrl + Enter to submit</span>
          <button className="primary" disabled={current.loading || !question.trim()} onClick={submit}>Ask</button></div>
      </section>
      <section className="output-panel">
        {current.loading && <Spinner label="Thinking…" />}
        <ErrorBox error={current.error} onRetry={submit} />
        {!thread && !current.loading && !current.error && <Empty text="Answers appear here." />}
        {thread && version === 'v2' && v2.data && (
          <ThreadView thread={thread} onThread={setThread} suggestions={v2.data.followupSuggestions}>
            {v2.data.hasHiddenCode && (
              <div className="subpanel">
                {pseudo.loading && <Spinner label="Translating the example into pseudocode…" />}
                <ErrorBox error={pseudo.error} onRetry={pseudo.rerun} />
                {pseudo.data && <LineExplainer title="Pseudocode" kind="pseudocode" lines={pseudo.data.explanations} />}
              </div>
            )}
            <FunctionDocs functionNames={v2.data.functionNames} />
          </ThreadView>
        )}
        {thread && version === 'v1' && v1.data && (
          <ThreadView thread={thread} onThread={setThread}
            renderFirstAnswer={() => <KeywordAnswer answer={v1.data!.answer} keywords={v1.data!.keywords} />} />
        )}
      </section>
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="empty">{text}</div>;
}
