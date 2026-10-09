// Process 4 ([tool_3 match] function names against the C documentation database)
// and process 5 ([human select] a function → [tool_1 select] its documentation).
import { useEffect, useState } from 'react';
import type { CDoc } from '../../shared/types.ts';
import { post } from '../lib.tsx';

export function FunctionDocs({ functionNames }: { functionNames: string[] }) {
  const [docs, setDocs] = useState<CDoc[] | null>(null); // function_documentations
  const [selected, setSelected] = useState<string | null>(null); // selected_documented_function

  useEffect(() => {
    setDocs(null);
    setSelected(null);
    if (!functionNames.length) return;
    post<{ docs: CDoc[] }>('/api/v2/docs', { functionNames }).then((r) => setDocs(r.docs)).catch(() => setDocs([]));
  }, [functionNames.join('|')]);

  if (!functionNames.length) return null;
  const selectedDoc = docs?.find((d) => d.name === selected) ?? null; // selected_function_documentation (tool_1 select)

  return (
    <div className="function-docs">
      <div className="panel-title">Relevant C functions</div>
      {docs === null ? (
        <div className="hint">Looking up documentation…</div>
      ) : docs.length === 0 ? (
        <div className="hint">No documentation found for: {functionNames.join(', ')}</div>
      ) : (
        <>
          <div className="chips">
            {docs.map((d) => (
              <button key={d.name} className={`chip mono ${selected === d.name ? 'active' : ''}`} onClick={() => setSelected(selected === d.name ? null : d.name)}>
                {d.name}()
              </button>
            ))}
          </div>
          {selectedDoc && (
            <div className="doc-card">
              <div className="doc-head"><code>#include &lt;{selectedDoc.header}&gt;</code></div>
              <pre className="doc-sig">{selectedDoc.signature}</pre>
              <p>{selectedDoc.description}</p>
              <p><strong>Returns:</strong> {selectedDoc.returns}</p>
              {selectedDoc.example && (<><div className="card-kicker">Usage</div><pre className="doc-sig">{selectedDoc.example}</pre></>)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
