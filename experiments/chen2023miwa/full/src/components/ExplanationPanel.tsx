// explanation_1 + process 2's human select: hovering an entity selects it (description_entity).
import type { EntityRef, ExplanationLine } from '../lib/translator.ts';

interface Props {
  lines: ExplanationLine[];
  activeStmt: string | null;
  changedStmts?: Set<string>;
  matchInfo: { entity: EntityRef; count: number } | null;
  onHover(entity: EntityRef | null): void;
}

export function ExplanationPanel({ lines, activeStmt, changedStmts, matchInfo, onHover }: Props) {
  return (
    <section className="panel explanation">
      <header>
        <h2>Explanation</h2>
        <span className="sub">
          {matchInfo
            ? `“${matchInfo.entity.label}” matches ${matchInfo.count} element${matchInfo.count === 1 ? '' : 's'} on the current page`
            : 'Hover an underlined entity to see it on the page'}
        </span>
      </header>
      {lines.length === 0 ? (
        <p className="empty">Demonstrate some actions on the page and the synthesized script will be explained here, step by step.</p>
      ) : (
        <ol className="steps">
          {lines.map((l, i) => (
            <li
              key={i}
              style={{ paddingLeft: 8 + l.depth * 22 }}
              className={`${activeStmt === l.stmtId ? 'active' : ''} ${changedStmts?.has(l.stmtId) ? 'changed' : ''}`}
            >
              <span className="num">{l.num}</span>
              <span>
                {l.segments.map((s, j) =>
                  typeof s === 'string' ? (
                    <span key={j}>{s}</span>
                  ) : (
                    <span key={j} className="entity" tabIndex={0} onMouseEnter={() => onHover(s.entity)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(s.entity)} onBlur={() => onHover(null)}>
                      {s.entity.label}
                    </span>
                  ),
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
