// r1 shown as a table. P1 [human select]: clicking a row selects r2.
import { useState } from "react";
import type { Dataset, Labeling } from "../types";
import { LabelBadge } from "./common";

export function DatasetView({
  dataset,
  selectedId,
  onSelect,
  exampleLabelings,
}: {
  dataset: Dataset;
  selectedId: string | null;
  onSelect: (id: string) => void;
  exampleLabelings: Record<string, Labeling>;
}) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "gold" | "unlabeled">("all");
  const rows = dataset.rows.filter(
    (r) =>
      (filter === "all" || (filter === "gold" ? !!r.gold : !r.gold)) &&
      (!q || (r.fields[dataset.textColumn] ?? "").toLowerCase().includes(q.toLowerCase())),
  );
  const confirmed = dataset.rows.filter((r) => r.gold).length;
  return (
    <div className="dataset">
      <div className="panel-head">
        <h3>Dataset</h3>
        <span className="muted small">
          {confirmed}/{dataset.rows.length} confirmed
        </span>
      </div>
      <div className="row gap small-pad">
        <input className="grow" placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">all</option>
          <option value="gold">confirmed</option>
          <option value="unlabeled">unconfirmed</option>
        </select>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr>
              <th>#</th>
              <th>{dataset.textColumn}</th>
              <th>label</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const ml = exampleLabelings[r.id];
              return (
                <tr key={r.id} className={r.id === selectedId ? "selected" : ""} onClick={() => onSelect(r.id)}>
                  <td className="muted small">{r.id.replace("row", "")}</td>
                  <td>{r.fields[dataset.textColumn]}</td>
                  <td>
                    {r.gold ? (
                      <LabelBadge label={r.gold} labels={dataset.labels} title="confirmed label" />
                    ) : ml ? (
                      <span className="faded">
                        <LabelBadge label={ml.label} labels={dataset.labels} title="model label (unconfirmed)" />
                      </span>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
