// v2: process 7.   v1: process 17.
import { useState } from 'react';
import type { Version, WriteV1Result, WriteV2Result } from '../../shared/types.ts';
import { FunctionDocs } from '../components/FunctionDocs.tsx';
import { LineExplainer } from '../components/LineExplainer.tsx';
import { ErrorBox, Spinner, post, useAsync } from '../lib.tsx';
import { Empty } from './GeneralQuestion.tsx';

export function HelpWrite({ version }: { version: Version }) {
  const [requirements, setRequirements] = useState(''); // program_requirements
  const v2 = useAsync((r: string) => post<WriteV2Result>('/api/v2/write', { requirements: r }));
  const v1 = useAsync((r: string) => post<WriteV1Result>('/api/v1/write', { requirements: r }));
  const current = version === 'v2' ? v2 : v1;
  const submit = () => requirements.trim() && current.run(requirements);

  return (
    <div className="mode">
      <section className="input-panel">
        <label htmlFor="req">What should your program or function do?</label>
        <textarea id="req" rows={8} value={requirements} onChange={(e) => setRequirements(e.target.value)}
          placeholder="e.g. Read integers from stdin until EOF and print their average." />
        <div className="row"><span className="hint">You will get pseudocode, not code — you write the C yourself.</span>
          <button className="primary" disabled={current.loading || !requirements.trim()} onClick={submit}>Help me write it</button></div>
      </section>
      <section className="output-panel">
        {current.loading && <Spinner label="Planning…" />}
        <ErrorBox error={current.error} onRetry={current.rerun} />
        {!current.data && !current.loading && !current.error && <Empty text="Pseudocode appears here." />}
        {version === 'v2' && v2.data && (
          <>
            <LineExplainer title="Pseudocode" kind="pseudocode" lines={v2.data.explanations} />
            <FunctionDocs functionNames={v2.data.functionNames} />
            <div className="row"><span /><button className="link" onClick={v2.rerun}>Regenerate</button></div>
          </>
        )}
        {version === 'v1' && v1.data && (
          <>
            <div className="panel-title">Subgoals</div>
            <ol className="subgoals">{v1.data.subgoals.map((s, i) => <li key={i}>{s}</li>)}</ol>
            <div className="panel-title">Pseudocode</div>
            <pre className="code-block pseudocode plain">{v1.data.pseudocode}</pre>
            <div className="row"><span /><button className="link" onClick={v1.rerun}>Regenerate</button></div>
          </>
        )}
      </section>
    </div>
  );
}
