import { useMemo } from 'react';
import { graphToRegex, isUnconstrained, type ConstraintGraph } from '../../shared/constraints.ts';
import { exportCode } from '../../shared/tools.ts';

const PY_KW = /\b(def|return|import|from|for|in|if|else|raise|and|or|not|is|None|True|False|while|class|with|as|lambda)\b/g;

/** minimal Python highlighting: strings, comments, keywords */
function highlight(code: string) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return code
    .split('\n')
    .map((line) => {
      const ci = line.indexOf('#');
      const inString = ci >= 0 && (line.slice(0, ci).split('"').length - 1) % 2 === 1;
      const [body, comment] = ci >= 0 && !inString ? [line.slice(0, ci), line.slice(ci)] : [line, ''];
      const parts = esc(body).split(/("(?:[^"\\]|\\.)*")/g);
      const html = parts.map((p, i) => (i % 2 ? `<span class="py-str">${p}</span>` : p.replace(PY_KW, '<span class="py-kw">$1</span>'))).join('');
      return html + (comment ? `<span class="py-com">${esc(comment)}</span>` : '');
    })
    .join('\n');
}

/** Process 7: [tool translate] constraint_graph → controlled_code. */
export function ExportPanel({ graph }: { graph: ConstraintGraph }) {
  const code = useMemo(() => exportCode(graph), [graph]);
  const regex = graphToRegex(graph);
  const download = () => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/x-python' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'controlled_generator.py';
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="panel-stack">
      <section>
        <h3>Export controlled generator</h3>
        <p className="muted">
          Python module that generates descriptions with the same prompt and rejects outputs whose control states violate{' '}
          <code>{regex || 'nothing (unconstrained)'}</code>.
        </p>
        {(isUnconstrained(graph) || regex === null) && <p className="error">The current graph does not constrain generation.</p>}
        <div className="row">
          <button className="primary" onClick={download}>Download controlled_generator.py</button>
          <button onClick={() => navigator.clipboard.writeText(code)}>Copy</button>
        </div>
        <pre className="code" dangerouslySetInnerHTML={{ __html: highlight(code) }} />
      </section>
    </div>
  );
}
