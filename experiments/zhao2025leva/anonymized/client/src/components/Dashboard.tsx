// r7*: the rendered dashboard views of r8 over r6. tool_1 execute applies the r9 selection as a cross-filter.
import { useEffect, useMemo, useRef } from "react";
import { changeset, type View } from "vega";
import type { DashboardSpec, DataProfile, DataSelection, Row } from "../../../shared/types";
import { colType, rowInSelection } from "../../../shared/tools";
import { toVegaLite } from "../../../shared/vegalite";
import { VegaChart } from "./VegaChart";

interface Props {
  r1: DataProfile;
  r6: Row[];
  r8: DashboardSpec;
  r9: DataSelection | null;
  onSelect: (sel: DataSelection | null) => void;
}

/** Converts a Vega-Lite selection signal value into an r9 record. */
function toSelection(viewId: string, field: string, value: Record<string, unknown>, r1: DataProfile): DataSelection | null {
  const entries = Object.entries(value ?? {});
  if (!entries.length) return null;
  const [, v] = entries[0];
  if (!Array.isArray(v) || !v.length) return null;
  if (colType(r1, field) === "nominal") return { viewId, field, kind: "point", values: v.map(String) };
  const [a, b] = v.map((x) => Number(x instanceof Date ? x.getTime() : x));
  return { viewId, field, kind: "interval", range: [Math.min(a, b), Math.max(a, b)] };
}

export function Dashboard({ r1, r6, r8, r9, onSelect }: Props) {
  const views = useRef(new Map<string, View>());
  const timer = useRef<number | undefined>(undefined);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // tool_1 execute: mark every row as inside or outside the selection (r7_1 when r9 is null, r7_2 otherwise).
  const marked = useMemo(
    () => r6.map((r) => ({ ...r, __sel: r9 ? rowInSelection(r, r9, r1) : true })),
    [r6, r9, r1],
  );
  const r9Ref = useRef(r9);
  r9Ref.current = r9;
  const markedRef = useRef(marked);
  markedRef.current = marked;

  useEffect(() => {
    for (const view of views.current.values()) {
      view.change("table", changeset().remove(() => true).insert(marked)).runAsync();
    }
  }, [marked]);

  const specs = useMemo(() => r8.views.map((v) => ({ v, vl: toVegaLite(v.spec, r1, { kind: "dashboard" }) })), [r8, r1]);

  return (
    <div className="dashboard">
      {specs.map(({ v, vl }) => (
        <div key={v.id} className={`view ${r9?.viewId === v.id ? "view-active" : ""}`}>
          <div className="view-title">
            <span className="view-id">{v.id}</span> {v.spec.title}
          </div>
          <VegaChart
            spec={vl}
            onView={(view) => {
              views.current.set(v.id, view);
              view.change("table", changeset().insert(markedRef.current)).runAsync();
              view.addSignalListener("sel", (_name, value) => {
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(() => {
                  const sel = toSelection(v.id, v.spec.x, value as Record<string, unknown>, r1);
                  // An emptied brush only clears r9 if r9 came from this view.
                  if (!sel && r9Ref.current && r9Ref.current.viewId !== v.id) return;
                  onSelectRef.current(sel);
                }, 250);
              });
            }}
            onUnmount={() => views.current.delete(v.id)}
          />
        </div>
      ))}
    </div>
  );
}
