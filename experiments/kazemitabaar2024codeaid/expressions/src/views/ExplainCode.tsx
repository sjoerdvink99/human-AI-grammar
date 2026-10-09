// v2: processes 8 → 9.   v1: process 18.
import { useState } from 'react';
import type { ExplainResult, Version } from '../../shared/types.ts';
import { CodeInput } from '../components/CodeInput.tsx';
import { FunctionDocs } from '../components/FunctionDocs.tsx';
import { LineExplainer } from '../components/LineExplainer.tsx';
import { ErrorBox, Markdown, Spinner, post, useAsync } from '../lib.tsx';
import { Empty } from './GeneralQuestion.tsx';

export function ExplainCode({ version }: { version: Version }) {
  const [code, setCode] = useState(''); // explain_code
  const explain = useAsync((v: Version, c: string) => post<ExplainResult>(`/api/${v}/explain`, { code: c }));
  const submit = () => code.trim() && explain.run(version, code);
  const data = explain.args?.[0] === version ? explain.data : null;

  return (
    <div className="mode">
      <section className="input-panel">
        <label>Code to explain</label>
        <CodeInput value={code} onChange={setCode} rows={18} placeholder="Paste C code you want to understand…" />
        <div className="row"><span /><button className="primary" disabled={explain.loading || !code.trim()} onClick={submit}>Explain</button></div>
      </section>
      <section className="output-panel">
        {explain.loading && <Spinner label="Reading the code…" />}
        <ErrorBox error={explain.error} onRetry={explain.rerun} />
        {!data && !explain.loading && !explain.error && <Empty text="The explanation appears here." />}
        {data && (
          <>
            <div className="panel-title">Summary</div>
            <Markdown text={data.summary} />
            <LineExplainer title="Line-by-line" kind="c" lines={data.lineExplanations} />
            {version === 'v2' && <FunctionDocs functionNames={data.functionNames} />}
            <div className="row"><span /><button className="link" onClick={explain.rerun}>Regenerate</button></div>
          </>
        )}
      </section>
    </div>
  );
}
