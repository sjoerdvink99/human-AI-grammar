/**
 * The transformations that have run, in grammar notation. Not part of the design: an inspection
 * aid so each step of each process can be seen as it happens.
 */
import { useAppState } from '../state/useStore';

export function ProcessTrace() {
  const state = useAppState();
  const entries = [...state.trace].reverse();
  return (
    <section className="trace">
      <h2>Process trace</h2>
      {entries.length === 0 ? (
        <p className="field-note">No transformations yet. Submit a target molecule to start process 1.</p>
      ) : (
        <ol>
          {entries.map((entry, i) => (
            <li key={entries.length - i}>
              <span className="trace-process">process {entry.process}</span>
              <code className="trace-transform">{entry.transform}</code>
              <code className="trace-produces">{entry.produces}</code>
              <span className="trace-detail">{entry.detail}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
