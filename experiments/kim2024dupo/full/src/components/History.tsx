// Exploration history (process 8 reversal) and artboard versions (process 4 keeps previous versions).
import { useStore } from '../state/store';
import { FormalRule } from './FormalRule';

export function History() {
  const constraints = useStore((s) => s.constraints);
  const unhide = useStore((s) => s.unhide);
  const ab = useStore((s) => s.artboards.find((a) => a.id === s.activeId));
  const revert = useStore((s) => s.revert);

  return (
    <section className="panel">
      <h3>History</h3>
      <h4>Hidden suggestions</h4>
      {constraints.excluded.length === 0 && <p className="muted">None. Hiding a suggestion excludes its unique transformations.</p>}
      <ul className="history">
        {[...constraints.excluded].reverse().map((e) => (
          <li key={e.id}>
            <div>
              <strong>{e.label}</strong>
              <span className="muted"> · excludes {e.kind === 'single' ? 'transformations' : 'this exact combination'}:</span>
            </div>
            {e.rules.map((r, i) => (
              <div key={i}>
                <FormalRule rule={r} />
              </div>
            ))}
            <button className="btn small" onClick={() => unhide(e.id)}>
              Unhide
            </button>
          </li>
        ))}
      </ul>
      {ab && ab.versions.length > 0 && (
        <>
          <h4>Versions of {ab.name}</h4>
          <ul className="history">
            {ab.versions
              .map((v, i) => ({ v, i }))
              .reverse()
              .slice(0, 10)
              .map(({ v, i }) => (
                <li key={i}>
                  <span>
                    v{i + 1} <span className="muted">— {v.reason}</span>
                  </span>
                  <button className="btn small" onClick={() => revert(ab.id, i)}>
                    Revert
                  </button>
                </li>
              ))}
          </ul>
        </>
      )}
    </section>
  );
}
