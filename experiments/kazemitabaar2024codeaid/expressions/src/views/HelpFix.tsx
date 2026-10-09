// v2: processes 10 → 11.   v1: process 19.
import { useState } from 'react';
import type { FixV1Result, FixV2Result, Version } from '../../shared/types.ts';
import { CodeInput } from '../components/CodeInput.tsx';
import { LineExplainer } from '../components/LineExplainer.tsx';
import { ErrorBox, Markdown, Spinner, post, useAsync } from '../lib.tsx';
import { Empty } from './GeneralQuestion.tsx';

export function HelpFix({ version }: { version: Version }) {
  const [code, setCode] = useState(''); // buggy_code
  const [context, setContext] = useState(''); // debug_context
  const v2 = useAsync((c: string, x: string) => post<FixV2Result>('/api/v2/fix', { code: c, context: x }));
  const v1 = useAsync((c: string, x: string) => post<FixV1Result>('/api/v1/fix', { code: c, context: x }));
  const current = version === 'v2' ? v2 : v1;
  const submit = () => code.trim() && current.run(code, context);

  return (
    <div className="mode">
      <section className="input-panel">
        <label>Code with a bug</label>
        <CodeInput value={code} onChange={setCode} rows={16} placeholder="Paste the code that is not working…" />
        <label htmlFor="ctx">What goes wrong? (expected vs. actual behavior, error messages)</label>
        <textarea id="ctx" rows={3} value={context} onChange={(e) => setContext(e.target.value)}
          placeholder="e.g. It prints the wrong sum for 1 2 3, and crashes on empty input." />
        <div className="row"><span /><button className="primary" disabled={current.loading || !code.trim()} onClick={submit}>Help me fix it</button></div>
      </section>
      <section className="output-panel">
        {current.loading && <Spinner label="Looking for the bug…" />}
        <ErrorBox error={current.error} onRetry={current.rerun} />
        {!current.data && !current.loading && !current.error && <Empty text="Hints appear here." />}
        {version === 'v2' && v2.data && (
          <>
            <div className="panel-title">What is wrong</div>
            <Markdown text={v2.data.summary} />
            {v2.data.labels.every((l) => l === 'unchanged') ? (
              <div className="hint">No line-level changes were detected.</div>
            ) : (
              <LineExplainer title="Where to look" kind="c" lines={v2.data.lineExplanations} labels={v2.data.labels}
                emptyHint="Highlighted lines need attention. Hover or click one to see a hint." />
            )}
            <div className="row"><span /><button className="link" onClick={v2.rerun}>Regenerate</button></div>
          </>
        )}
        {version === 'v1' && v1.data && (
          <>
            <div className="panel-title">Suggestions</div>
            <ul className="suggestion-list">{v1.data.suggestions.map((s, i) => <li key={i}><Markdown text={s} /></li>)}</ul>
            <div className="row"><span /><button className="link" onClick={v1.rerun}>Regenerate</button></div>
          </>
        )}
      </section>
    </div>
  );
}
