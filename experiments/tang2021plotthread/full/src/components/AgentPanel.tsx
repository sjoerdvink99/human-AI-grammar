/** agent_trigger (instruction categorical): the designer's request for AI-generated alternatives. */
export function AgentPanel(props: {
  running: boolean;
  limit: number;
  setLimit: (n: number) => void;
  onTrigger: () => void;
  onStop: () => void;
  progress: number;
  error: string | null;
  disabledReason?: string | null;
}) {
  return (
    <div className="panel">
      <h3>AI layout agent</h3>
      <p className="hint">
        The agent compares the optimizer's original layout with your layout and predicts one editing action at a time.
        Each action is applied by the optimizer and kept as a suggestion.
      </p>
      <label className="row">
        Action limit
        <input type="number" min={1} max={40} value={props.limit} disabled={props.running}
          onChange={(e) => props.setLimit(Math.max(1, Math.min(40, Number(e.target.value) || 15)))} />
      </label>
      {props.running ? (
        <>
          <progress max={props.limit} value={props.progress} />
          <button onClick={props.onStop}>Stop</button>
        </>
      ) : (
        <button className="primary" disabled={!!props.disabledReason} onClick={props.onTrigger} title={props.disabledReason ?? ''}>
          ✨ Suggest alternatives
        </button>
      )}
      {props.disabledReason && !props.running && <p className="hint">{props.disabledReason}</p>}
      {props.error && <p className="error">{props.error}</p>}
    </div>
  );
}
