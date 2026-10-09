// Loop history (processes 3 and 4 return to an earlier state): every round is kept, can be compared and reverted to.
import { useState } from "react";
import type { Project } from "../../../shared/types.ts";
import { api } from "../api.ts";
import { pct } from "./ui.tsx";

interface Props {
  project: Project;
  run: (fn: () => Promise<Project>) => Promise<void>;
}

const ruleLines = (src: string) =>
  src
    .split("\n")
    .map((l) => l.replace(/\s+#.*$/, "").trim())
    .filter((l) => l && !l.startsWith("#"));

export default function RoundsPanel({ project, run }: Props) {
  const [compare, setCompare] = useState<number | null>(null);
  const cur = project.rounds[project.currentRound];
  const other = compare !== null ? project.rounds.find((r) => r.n === compare) : undefined;

  if (!project.rounds.length) return <p className="hint pad">No rounds yet.</p>;

  const W = 260,
    H = 50;
  const pts = project.rounds.map((r, i) => {
    const x = project.rounds.length === 1 ? W / 2 : (i / (project.rounds.length - 1)) * (W - 10) + 5;
    const v = r.evaluation.overall.goldAccuracy ?? r.evaluation.overall.trainAccuracy ?? 0;
    return [x, H - 5 - v * (H - 10)] as const;
  });

  return (
    <div className="pad">
      <svg width={W} height={H} className="spark" aria-label="accuracy per round">
        <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke="#2e86ab" strokeWidth={2} />
        {pts.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i === project.currentRound ? 4 : 2.5} fill={i === project.currentRound ? "#d1495b" : "#2e86ab"} />
        ))}
      </svg>
      <small className="hint">Agreement with known labels per round</small>
      <table className="rounds">
        <thead>
          <tr>
            <th>#</th>
            <th>From</th>
            <th>Rules</th>
            <th>Your labels</th>
            <th>Covered</th>
            <th>Yours</th>
            <th>Known</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {[...project.rounds].reverse().map((r) => {
            const idx = project.rounds.indexOf(r);
            const o = r.evaluation.overall;
            return (
              <tr key={r.n} className={idx === project.currentRound ? "current" : ""}>
                <td>{r.n}</td>
                <td>{r.origin === "edited" ? "edit" : "labels"}</td>
                <td>{r.evaluation.rules.length}</td>
                <td>{r.humanLabels ? Object.keys(r.humanLabels).length : "—"}</td>
                <td>{pct(o.coverage)}</td>
                <td>{pct(o.trainAccuracy)}</td>
                <td>{pct(o.goldAccuracy)}</td>
                <td className="actions">
                  {idx !== project.currentRound && (
                    <>
                      <button onClick={() => run(() => api.setRound(r.n))} title="make this round current (restores its labels)">
                        Revert
                      </button>
                      <button onClick={() => setCompare(compare === r.n ? null : r.n)} className={compare === r.n ? "active" : ""}>
                        Diff
                      </button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {cur && other && <RoundDiff a={other} b={cur} project={project} />}
    </div>
  );
}

function RoundDiff({ a, b, project }: { a: Project["rounds"][number]; b: Project["rounds"][number]; project: Project }) {
  const la = ruleLines(a.rulesSource),
    lb = ruleLines(b.rulesSource);
  const removed = la.filter((l) => !lb.includes(l));
  const added = lb.filter((l) => !la.includes(l));
  const changed = project.images.filter((i) => a.ruleLabels[i.id] !== b.ruleLabels[i.id]);
  return (
    <div className="diff">
      <h3>
        Round {a.n} → round {b.n}
      </h3>
      {removed.map((l) => (
        <div key={"-" + l} className="del">
          − {l}
        </div>
      ))}
      {added.map((l) => (
        <div key={"+" + l} className="add">
          + {l}
        </div>
      ))}
      {!removed.length && !added.length && <p className="hint">Same rules.</p>}
      <p className="hint">{changed.length} image(s) changed label.</p>
      <div className="changed">
        {changed.slice(0, 24).map((i) => (
          <figure key={i.id} title={`${a.ruleLabels[i.id]} → ${b.ruleLabels[i.id]}`}>
            <img src={`/images/${i.file}`} alt="" />
            <figcaption>
              {a.ruleLabels[i.id]}→{b.ruleLabels[i.id]}
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}
