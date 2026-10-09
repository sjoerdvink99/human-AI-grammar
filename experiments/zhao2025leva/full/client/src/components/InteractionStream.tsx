// Process 5: [tool_1 translate] history → interaction_stream (visual timeline), and [human select] → selected_path.
import type { History } from "../../../shared/types.ts";

interface Props {
  history: History;
  selectedRound: string | null;
  onSelectRound: (roundId: string) => void;
  onGenerateReport: (roundId: string) => void;
  onEndRound: () => void;
  busy: boolean;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export default function InteractionStream({ history, selectedRound, onSelectRound, onGenerateReport, onEndRound, busy }: Props) {
  const rounds = history.rounds;
  return (
    <section className="stream" data-tour="stream">
      <div className="stream-head">
        <strong>Interaction stream</strong>
        <span className="muted small">Each row is an exploration round; each card a saved step. Select a round to generate a report.</span>
        <span className="grow" />
        <button onClick={onEndRound} disabled={!rounds.length || !!rounds.at(-1)?.endedAt}>
          End round
        </button>
      </div>
      <div className="stream-rows">
        {rounds.length === 0 && <div className="muted small">No saved steps yet.</div>}
        {rounds.map((r, ri) => (
          <div
            key={r.id}
            className={`round ${selectedRound === r.id ? "picked" : ""}`}
            onClick={() => onSelectRound(r.id)}
            role="button"
            tabIndex={0}
          >
            <div className="round-label">
              <b>Round {ri + 1}</b>
              <div className="muted small">
                {time(r.startedAt)}
                {r.endedAt ? `–${time(r.endedAt)}` : " · open"}
              </div>
              {r.task && <div className="small task-snippet" title={r.task}>{r.task}</div>}
              {selectedRound === r.id && (
                <button
                  className="primary small-btn"
                  disabled={busy || !r.steps.length}
                  onClick={(e) => {
                    e.stopPropagation();
                    onGenerateReport(r.id);
                  }}
                >
                  Generate report
                </button>
              )}
            </div>
            <div className="steps">
              {r.steps.map((s, si) => (
                <div key={s.id} className="step-wrap">
                  {si > 0 && <div className="connector" />}
                  <div className={`step-card ${s.mode}`} title={s.insights.map((i) => "• " + i.text).join("\n")}>
                    {s.screenshots[0] && <img src={s.screenshots[0]} alt="" />}
                    <div className="small">
                      <b>{si + 1}.</b> {s.mode === "direct" ? "Insights" : "Q"}: {s.question ?? s.selection.description}
                    </div>
                    <div className="muted small">
                      {s.selection.count} reviews · {s.insights.length} findings
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
