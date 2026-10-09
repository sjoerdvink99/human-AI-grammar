import { useEffect, useState } from "react";
import { useStore } from "../store";
import { api } from "../api";
import { Candidates, Status, useGen } from "./Candidates";
import { composeOutline } from "../../../shared/outline";
import type { PointGroup } from "../../../shared/types";

/** P1: r1 + r2 → model main ideas r4* → pick r5* → model points r7* → pick r8* → tool compose r9. */
export function OutlineWizard({ topic, onDone }: { topic: string; onDone: () => void }) {
  const { ws, commitOutline, setTopic } = useStore();
  const ideas = useGen<string[]>(); // r4*
  const [chosenIdeas, setChosenIdeas] = useState<string[]>([]); // r5*
  const groups = useGen<PointGroup[]>(); // r7*
  const [chosenPoints, setChosenPoints] = useState<Record<string, string[]>>({}); // r8*

  const genIdeas = () =>
    ideas.run(async () => (await api<{ ideas: string[] }>("main-ideas", { notes: ws.notes, topic })).ideas);
  useEffect(() => {
    setTopic(topic);
    groups.setData(null);
    setChosenIdeas([]);
    genIdeas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic]);

  const genPoints = () =>
    groups.run(async () => {
      const r = await api<{ groups: PointGroup[] }>("points", { notes: ws.notes, topic, ideas: chosenIdeas });
      setChosenPoints(Object.fromEntries(r.groups.map((g) => [g.idea, g.points.slice(0, 3)])));
      return r.groups;
    });

  const build = () => {
    if (!groups.data) return;
    commitOutline(composeOutline(topic, groups.data, chosenPoints));
    onDone();
  };

  return (
    <div className="wizard">
      <div className="wizard-head">
        <div>
          <div className="eyebrow">Building an outline around</div>
          <div className="topic">“{topic}”</div>
        </div>
        <button className="ghost" onClick={onDone}>
          Cancel
        </button>
      </div>

      <h3>1 · Choose main ideas</h3>
      <Status loading={ideas.loading} error={ideas.error} label="Proposing main ideas…" onRetry={genIdeas} />
      {ideas.data && (
        <>
          <Candidates items={ideas.data} selected={chosenIdeas} onChange={setChosenIdeas} />
          <div className="row">
            <button onClick={genIdeas} disabled={ideas.loading}>
              ↻ Other ideas
            </button>
            <button className="primary" disabled={!chosenIdeas.length || groups.loading} onClick={genPoints}>
              Suggest supporting points for {chosenIdeas.length} idea{chosenIdeas.length === 1 ? "" : "s"} →
            </button>
          </div>
        </>
      )}

      {(groups.loading || groups.error || groups.data) && <h3>2 · Choose supporting points</h3>}
      <Status loading={groups.loading} error={groups.error} label="Proposing points for each idea…" onRetry={genPoints} />
      {groups.data &&
        groups.data.map((g) => (
          <div key={g.idea} className="group">
            <div className="group-title">{g.idea}</div>
            <Candidates
              items={g.points}
              selected={chosenPoints[g.idea] ?? []}
              onChange={(s) => setChosenPoints((c) => ({ ...c, [g.idea]: s }))}
            />
          </div>
        ))}
      {groups.data && (
        <div className="row">
          <button onClick={genPoints} disabled={groups.loading}>
            ↻ Other points
          </button>
          <button className="primary" onClick={build}>
            Build outline
          </button>
        </div>
      )}
    </div>
  );
}
