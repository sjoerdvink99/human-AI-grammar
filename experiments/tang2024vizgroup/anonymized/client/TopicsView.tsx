// Process 2 trigger and view: r7 embeddings (shown as heat strips), r8 clusters, r9 names, r10 topic labels.
import { api } from "./api";
import { JobBar, type ViewProps } from "./App";
import { colorFor } from "./colors";

export function TopicsView({ state, jobs, refresh }: ViewProps) {
  const job = jobs.process2;
  const t = state.topics;
  const run = async () => {
    await api("/process2", "POST").catch((e) => alert(e.message));
    await refresh();
  };
  const names = t?.clusterNames.map((c) => c.name) ?? [];
  return (
    <div className="view">
      <div className="row">
        <h2>Input topics <small>r7 → r8 → r9 → r10</small></h2>
        <button onClick={run} disabled={job?.running}>{t ? "Recompute topics" : "Discover topics"}</button>
      </div>
      <JobBar job={job} />
      <p className="muted small">
        An embedding model (model_2) maps each input to a vector over {t?.axes.length ?? 12} semantic axes; k-means (tool_2) clusters them;
        the judge model (model_1) names each cluster; the names are matched back to inputs as topic labels (tool_3).
      </p>
      {!t && <div className="empty">No topics yet.</div>}
      {t && (
        <div className="cards">
          {t.clusterNames.map((c) => {
            const members = state.examples.filter((e) => t.clusters[e.id] === c.cluster);
            return (
              <div className="card" key={c.cluster} style={{ borderTop: `4px solid ${colorFor("topic", c.name, names)}` }}>
                <h3>{c.name} <small className="muted">cluster {c.cluster} · {members.length}</small></h3>
                <p className="muted small">{c.description}</p>
                {members.map((e) => (
                  <div key={e.id} className="member">
                    <div className="strip" title={t.axes.map((a, i) => `${a}: ${t.embeddings[e.id]?.[i]?.toFixed(2)}`).join("\n")}>
                      {(t.embeddings[e.id] ?? []).map((v, i) => (
                        <span key={i} style={{ opacity: 0.1 + v * 0.9 }} />
                      ))}
                    </div>
                    <span className="small">{e.input}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
      {t && (
        <p className="muted small">
          Strips show each input's vector (r7); hover for axis values. Axes: {t.axes.join(" · ")}.
        </p>
      )}
    </div>
  );
}
