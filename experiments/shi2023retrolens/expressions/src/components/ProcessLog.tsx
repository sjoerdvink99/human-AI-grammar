/** A running trace of which grammar transformation fired, for walkthroughs. */
import type { System } from '../state/store';

export function ProcessLog({ sys }: { sys: System }) {
  const { state } = sys;
  return (
    <section className="panel log">
      <header>
        <h2>Transformation log</h2>
      </header>
      {state.log.length === 0 ? (
        <p className="empty">Nothing has run yet.</p>
      ) : (
        <ol>
          {state.log.map((l, i) => (
            <li key={`${l.at}-${i}`}>
              <span className="when">{l.at}</span>
              <span className="which">p{l.process}</span>
              <code>{l.step}</code>
              <small>{l.detail}</small>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
