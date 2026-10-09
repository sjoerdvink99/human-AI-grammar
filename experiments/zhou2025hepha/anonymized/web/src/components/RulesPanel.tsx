// Shows r10 (rules) with r12 (per-rule metrics) next to each rule, and r13 (suggestions) as a review queue.
import type { Project, Round } from "../../../shared/types.ts";
import { parseRules, ruleText } from "../../../shared/rules.ts";
import { Bar, pct } from "./ui.tsx";

interface Props {
  project: Project;
  round: Round | null;
  colors: Record<string, string>;
  onSelect: (s: Set<string>) => void;
}

const REASONS: Record<string, string> = {
  "disagrees-with-human": "rules contradict your label",
  "disagrees-with-gold": "rules contradict known label",
  conflict: "rules conflict",
  uncovered: "no rule applies",
  "weak-rule": "decided by a weak rule",
};

export default function RulesPanel({ project, round, colors, onSelect }: Props) {
  if (!project.records.length) return <p className="hint pad">Extract attributes first (setup panel).</p>;
  if (!round) return <p className="hint pad">Select some images and give them a label. Rules are learned automatically after every labelling action.</p>;
  const { rules } = parseRules(round.rulesSource);
  const ev = round.evaluation;
  const o = ev.overall;
  const imgById = new Map(project.images.map((i) => [i.id, i]));

  const decidedBy = (ri: number) =>
    new Set(Object.entries(round.firedBy).filter(([, f]) => f[0] === ri).map(([id]) => id));

  return (
    <div className="pad">
      <div className="round-head">
        Round {round.n} · {round.origin === "edited" ? "your edited rules" : "learned from your labels"}
        {project.currentRound !== project.rounds.length - 1 && <span className="tag">viewing older round</span>}
      </div>
      <div className="kpis">
        <div>
          <b>{pct(o.coverage)}</b>
          <span>covered ({o.covered}/{o.total})</span>
        </div>
        <div>
          <b>{pct(o.trainAccuracy)}</b>
          <span>agree with your labels</span>
        </div>
        <div>
          <b>{pct(o.goldAccuracy)}</b>
          <span>agree with known labels ({o.goldCount})</span>
        </div>
      </div>

      <h3>Rules <small>(first match wins)</small></h3>
      {rules.length === 0 && <p className="hint">No rules yet. Label images of at least one class.</p>}
      <ol className="rules">
        {rules.map((r, i) => {
          const m = ev.rules[i];
          return (
            <li key={i} onClick={() => onSelect(decidedBy(i))} title="Click to select the images this rule labels">
              <code>
                {r.conditions.map((c, j) => (
                  <span key={j}>
                    {j > 0 && <span className="kw"> AND </span>}
                    <span className="attr">{c.attr}</span> {c.op} <span className="val">{JSON.stringify(c.value)}</span>
                  </span>
                ))}
                <span className="kw"> → </span>
                <span className="chip" style={{ background: colors[r.label] }}>
                  {r.label}
                </span>
              </code>
              <div className="metrics">
                <Bar label="coverage" value={m.coverage} text={`${m.wins} img`} />
                <Bar label="vs yours" value={m.trainPrecision} text={m.trainCovered === null ? "—" : `${m.trainCovered} lab.`} />
                <Bar label="vs known" value={m.goldPrecision} text={`${m.goldCovered} known`} />
              </div>
              <span className="sr">{ruleText(r)}</span>
            </li>
          );
        })}
      </ol>

      <h3>Suggested to review next</h3>
      {round.suggestions === null ? (
        <p className="hint">No suggestions for hand-edited rules. Label more images to get suggestions again.</p>
      ) : round.suggestions.length === 0 ? (
        <p className="hint">Nothing to review — rules agree with everything labelled.</p>
      ) : (
        <>
          <button onClick={() => onSelect(new Set(round.suggestions!.map((s) => s.imageId)))}>Select all suggested</button>
          <ul className="suggestions">
            {round.suggestions.map((s) => {
              const img = imgById.get(s.imageId);
              return (
                <li key={s.imageId} onClick={() => onSelect(new Set([s.imageId]))}>
                  {img && <img src={`/images/${img.file}`} alt="" />}
                  <div>
                    <b>{REASONS[s.reason]}</b>
                    <small>{s.detail}</small>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
