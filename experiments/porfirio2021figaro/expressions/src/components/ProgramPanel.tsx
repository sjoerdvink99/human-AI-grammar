import type { ExecutionTrace, InteractionProgram } from '../types';
import { CodeView } from './CodeView';
import { ProgramGraph } from './ProgramGraph';

/** Process 4: execution_traces_1 and interaction_program_1. */
export function ProgramPanel({
  traces,
  program,
  canSynthesize,
  blockedReason,
  onSynthesize,
  stale,
}: {
  traces: ExecutionTrace[];
  program: InteractionProgram | null;
  canSynthesize: boolean;
  blockedReason?: string;
  onSynthesize: () => void;
  stale: boolean;
}) {
  return (
    <div className="program">
      <div className="row">
        <button className="primary" disabled={!canSynthesize} onClick={onSynthesize}>
          {program ? 'Re-synthesize program' : 'Synthesize program'}
        </button>
        {blockedReason && <span className="warn">{blockedReason}</span>}
        {program && stale && <span className="warn">Recordings changed since the last synthesis.</span>}
      </div>
      {program && (
        <>
          <h3>Interaction program</h3>
          <p className="hint">
            States are points in the interaction; arrows are events. Branches appear where scenes diverge — human
            events (blue) are what the robot waits for, robot actions (orange) are what it does.
          </p>
          <ProgramGraph program={program} />
          {program.warnings.length > 0 && (
            <ul className="warnings">
              {program.warnings.map((w, i) => (
                <li key={i}>⚠ {w}</li>
              ))}
            </ul>
          )}
        </>
      )}
      {traces.length > 0 && (
        <>
          <h3>Execution traces</h3>
          <div className="traces">
            {traces.map((t) => (
              <div key={t.recordingId} className="trace">
                <h4>{t.name}</h4>
                <CodeView source={t.source || '# (empty)'} />
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
