// Process 5: shows r18 groups, r19 critiques, r20 audits, r21 selection, r22 findings, r23 categories, r24 suggestions.
import { api } from "./api";
import { JobBar, type ViewProps } from "./App";
import { VERDICT_COLORS } from "./colors";

export function InsightsView({ state, jobs, refresh, goToSlices }: ViewProps & { goToSlices: () => void }) {
  const job = jobs.process5;
  const ins = state.insights;
  const run = async () => {
    await api("/process5", "POST").catch((e) => alert(e.message));
    await refresh();
  };
  const rowById = new Map(state.table.map((r) => [r.id, r]));
  return (
    <div className="view">
      <div className="row">
        <h2>Automatic insights</h2>
        <button onClick={run} disabled={job?.running || !state.table.length}>{ins?.summary ? "Re-run analysis" : "Find problem areas"}</button>
        {!state.topics && <span className="muted small">Tip: discover topics first so groups are per topic.</span>}
      </div>
      <JobBar job={job} />
      {!ins && <div className="empty">Groups outputs by topic × configuration, has the judge critique each group, audits those critiques, and suggests slices for the confirmed problems.</div>}
      {ins && (
        <>
          {ins.summary && (
            <section className="card findings">
              <h3>Findings <small className="muted">r22</small></h3>
              <p>{ins.summary}</p>
              {ins.suggestions.length > 0 && (
                <button onClick={goToSlices}>Review {ins.suggestions.length} suggested slices (r24) →</button>
              )}
            </section>
          )}
          <h3>Groups <small className="muted">r18 · r19 critique · r20 audit · r21 selected · r23 category</small></h3>
          <table className="grid">
            <thead><tr><th>group</th><th>verdicts</th><th>score</th><th>issues</th><th>audit</th><th>category</th></tr></thead>
            <tbody>
              {ins.groups.map((g) => {
                const c = ins.critiques.find((x) => x.groupId === g.id);
                const rv = ins.reviews.find((x) => x.groupId === g.id);
                const sel = ins.selected.includes(g.id);
                return (
                  <tr key={g.id} className={sel ? "hl" : ""}>
                    <td><b>{g.topic}</b><br /><span className="muted small">{g.configName} · {g.rowIds.length}</span></td>
                    <td>
                      <div className="stacked mini">
                        {(["pass", "partial", "fail"] as const).map((v) => {
                          const k = g.rowIds.filter((id) => rowById.get(id)?.verdict === v).length;
                          return k ? <div key={v} style={{ flex: k, background: VERDICT_COLORS[v] }}>{k}</div> : null;
                        })}
                      </div>
                    </td>
                    <td className="num">{c ? `${c.score}/5` : <span className="muted">…</span>}</td>
                    <td className="small">{c?.issues.length ? <ul>{c.issues.map((i, k) => <li key={k}>{i}</li>)}</ul> : c ? <span className="muted">none</span> : ""}</td>
                    <td className="small">
                      {rv && (<><span className={rv.confirmed ? "tag warn" : "tag"}>{rv.confirmed ? `confirmed · severity ${rv.severity}` : "not confirmed"}</span><div className="muted">{rv.reason}</div></>)}
                    </td>
                    <td>{ins.categories[g.id] && <span className="tag cat">{ins.categories[g.id]}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
