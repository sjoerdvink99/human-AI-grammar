// Process 5: r13 + r14 → human specify r22 (group by) → tool compose r23* (small multiples)
//            → tool translate r24 (one comparison chart).
import { useMemo, useState } from "react";
import type { Dataset } from "../../shared/types.ts";
import { GROUP_BYS, composeSmallMultiples, dailyMean, weekly, type GroupBy } from "../lib/tools.ts";
import { LineChart, PALETTE, fmt } from "./charts.tsx";

export function CompareGroups({ ds }: { ds: Dataset }) {
  const [groupBy, setGroupBy] = useState<GroupBy | null>(null); // r22
  const overview = useMemo(() => weekly(dailyMean(ds.rows)), [ds]); // r14 (shown as context)
  const multiples = useMemo(() => (groupBy ? composeSmallMultiples(ds, groupBy) : []), [ds, groupBy]); // r23*
  const all = multiples.flatMap((m) => m.points);
  const yDomain: [number, number] | undefined = all.length
    ? [Math.min(...all.map((p) => p.value)), Math.max(...all.map((p) => p.value))]
    : undefined;
  const xDomain: [number, number] | undefined = all.length
    ? [Math.min(...all.map((p) => p.t)), Math.max(...all.map((p) => p.t))]
    : undefined;

  return (
    <div className="compare">
      <div className="row top">
        <div className="mini-context">
          <div className="field-label">Overview</div>
          <LineChart series={[{ key: "o", label: "mean", points: overview, color: "#334155" }]} width={260} height={70} compact />
        </div>
        <div className="control">
          <span className="field-label">Compare by</span>
          <div className="seg">
            {GROUP_BYS.map((g) => (
              <button key={g} className={g === groupBy ? "on" : ""} onClick={() => setGroupBy(g)}>
                {g}
              </button>
            ))}
          </div>
          {(groupBy === "month" || groupBy === "weekday") && <p className="muted">Cyclic groups are shown as yearly means.</p>}
        </div>
      </div>
      {groupBy && (
        <>
          <div className="multiples">
            {multiples.map((m, i) => (
              <figure key={m.group} className="multiple">
                <figcaption>
                  <i style={{ background: PALETTE[i % PALETTE.length] }} /> {m.group}
                  <span className="muted">
                    {" "}
                    mean {fmt(m.mean)}
                  </span>
                </figcaption>
                <LineChart
                  series={[{ key: m.group, label: m.group, points: m.points, color: PALETTE[i % PALETTE.length] }]}
                  width={220}
                  height={90}
                  compact
                  yDomain={yDomain}
                  xDomain={xDomain}
                />
              </figure>
            ))}
          </div>
          <figure>
            <figcaption>All groups in one chart ({groupBy})</figcaption>
            <LineChart
              series={multiples.map((m, i) => ({ key: m.group, label: m.group, points: m.points, color: PALETTE[i % PALETTE.length] }))}
              unit={ds.unit}
              showLegend
            />
          </figure>
        </>
      )}
    </div>
  );
}
