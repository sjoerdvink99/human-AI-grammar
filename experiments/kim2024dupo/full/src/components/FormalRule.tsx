// Formal-medium display: a transformation rule with simple syntax highlighting.
import type { Rule } from '../types';

export function FormalRule({ rule }: { rule: Rule }) {
  const opt = rule.option && Object.keys(rule.option).length ? rule.option : null;
  return (
    <code className="rule">
      <span className="tk-action">{rule.action}</span> <span className="tk-spec">{rule.specifier}</span>
      {opt && (
        <>
          {' { '}
          {Object.entries(opt).map(([k, v], i) => (
            <span key={k}>
              {i > 0 && ', '}
              <span className="tk-key">{k}</span>: <span className="tk-val">{JSON.stringify(v)}</span>
            </span>
          ))}
          {' }'}
        </>
      )}
    </code>
  );
}

/** Highlight an ASP program: comments, rule heads, operators. */
export function AspCode({ program }: { program: string }) {
  return (
    <pre className="asp">
      {program.split('\n').map((line, i) => {
        if (line.trim().startsWith('%'))
          return (
            <div key={i} className="tk-comment">
              {line}
            </div>
          );
        const parts = line.split(/(:-|#count|#show|\{|\}|\bnot\b)/);
        return (
          <div key={i}>
            {parts.map((p, j) =>
              /^(:-|#count|#show|\{|\}|not)$/.test(p) ? (
                <span key={j} className="tk-kw">
                  {p}
                </span>
              ) : (
                <span key={j}>{p}</span>
              ),
            )}
          </div>
        );
      })}
    </pre>
  );
}
