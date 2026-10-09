// r7 (attribute schema) and r6 (attribute records) — the model's extraction output.
import type { Project } from "../../../shared/types.ts";

export default function AttributesPanel({ project, selection }: { project: Project; selection: Set<string> }) {
  if (!project.schema.length) return <p className="hint pad">No attributes extracted yet.</p>;
  const sel = project.records.filter((r) => selection.has(r.imageId)).slice(0, 30);
  const imgById = new Map(project.images.map((i) => [i.id, i]));

  const distribution = (name: string) => {
    const counts = new Map<string, number>();
    for (const r of project.records) {
      const v = r.values[name];
      const k = v === null || v === undefined ? "∅" : String(v);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  };

  return (
    <div className="pad">
      <h3>Attributes ({project.schema.length})</h3>
      <ul className="schema">
        {project.schema.map((a) => {
          const d = distribution(a.name);
          const total = project.records.length || 1;
          return (
            <li key={a.name}>
              <div>
                <code>{a.name}</code> <small>{a.type}</small>
                <span className={`tag ${a.origin}`}>{a.origin === "user" ? "yours" : "model"}</span>
              </div>
              <small className="hint">{a.description}</small>
              <div className="dist">
                {d.slice(0, 8).map(([v, c]) => (
                  <span key={v} title={`${v}: ${c}`} style={{ flexGrow: c / total }}>
                    {v}
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <h3>Selected images</h3>
      {sel.length === 0 ? (
        <p className="hint">Select images in the grid to see their extracted attributes.</p>
      ) : (
        <div className="scroll-x">
          <table className="records">
            <thead>
              <tr>
                <th />
                {project.schema.map((a) => (
                  <th key={a.name}>{a.name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sel.map((r) => (
                <tr key={r.imageId} title={r.issues?.join("\n")}>
                  <td>
                    <img src={`/images/${imgById.get(r.imageId)?.file}`} alt="" />
                  </td>
                  {project.schema.map((a) => (
                    <td key={a.name} className={r.values[a.name] === null ? "null" : ""}>
                      {r.values[a.name] === null ? "∅" : String(r.values[a.name])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
