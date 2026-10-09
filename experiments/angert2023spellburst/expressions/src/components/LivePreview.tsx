// Live, animated view of a sketch's rendering (the same execution tool, without capture).
import { useEffect, useMemo, useState } from 'react';
import { buildSrcdoc } from '../execute';

export default function LivePreview({ code }: { code: string }) {
  const runId = useMemo(() => Math.random().toString(36).slice(2), [code]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setError(null);
    const onMsg = (e: MessageEvent) => {
      if (e.data?.__sx === runId && e.data.type === 'error') setError((prev) => prev ?? e.data.message);
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [runId]);
  return (
    <div className="live-preview">
      <iframe key={runId} title="sketch preview" sandbox="allow-scripts" srcDoc={buildSrcdoc(code, runId, false)} />
      {error && <div className="error-box">⚠ {error}</div>}
    </div>
  );
}
