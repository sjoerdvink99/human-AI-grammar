import type { ViewProps } from "./common.ts";

export default function TableView({ data, selection, annotations, highlight, onSelect }: ViewProps) {
  const anns = annotations.map((a, i) => ({ ...a, n: i + 1 })).filter((a) => a.view === "table");
  const ids = selection ? new Set(selection.ids) : null;
  const hi = new Set(highlight?.ids ?? []);
  const annByRow = new Map<number, number[]>();
  annotations.forEach((a, i) => a.ids.forEach((id) => annByRow.set(id, [...(annByRow.get(id) ?? []), i + 1])));
  const rows = (ids ? data.filter((r) => ids.has(r.id)) : data)
    .slice()
    .sort((a, b) => Number(hi.has(b.id)) - Number(hi.has(a.id)) || (annByRow.has(b.id) ? 1 : 0) - (annByRow.has(a.id) ? 1 : 0));

  return (
    <div className="table-view">
      {anns.length > 0 && (
        <ol className="table-anns">
          {anns.map((a) => (
            <li key={a.id} value={a.n} className={`ann-${a.source}`}>
              {a.text}
            </li>
          ))}
        </ol>
      )}
      <div className="table-meta">
        {rows.length} of {data.length} reviews{selection ? ` · ${selection.description}` : ""}
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>Hotel</th>
              <th>City</th>
              <th>€</th>
              <th>★</th>
              <th>Review</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 200).map((r) => (
              <tr
                key={r.id}
                className={hi.has(r.id) ? "row-hi" : annByRow.has(r.id) ? "row-ann" : ""}
                onClick={() => onSelect({ view: "table", kind: "row", description: `review #${r.id} (${r.hotel}, ${r.city})`, filter: {}, ids: [r.id] })}
              >
                <td>
                  {r.id}
                  {annByRow.get(r.id)?.map((n) => (
                    <span key={n} className="badge">
                      {n}
                    </span>
                  ))}
                </td>
                <td>{r.hotel}</td>
                <td>{r.city}</td>
                <td>{r.price}</td>
                <td>{r.rating}</td>
                <td className="text">{r.text}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
