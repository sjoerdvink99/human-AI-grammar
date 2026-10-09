import { useEffect, useRef } from "react";
import embed from "vega-embed";
import type { View } from "vega";
import type { Row } from "../../../shared/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type VL = Record<string, any>;

interface Props {
  spec: VL;
  /** For standalone charts: inline rows. Dashboard charts use the named dataset "table", fed by onView. */
  rows?: Row[];
  onView?: (view: View) => void;
  onUnmount?: () => void;
  className?: string;
}

/** Renders one Vega-Lite chart. This is the rendering part of tool_1 and tool_3. */
export function VegaChart({ spec, rows, onView, onUnmount, className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const onViewRef = useRef(onView);
  onViewRef.current = onView;
  useEffect(() => {
    if (!ref.current) return;
    let view: View | undefined;
    let cancelled = false;
    let full: VL = rows && !spec.data ? { ...spec, data: { values: rows } } : spec;
    if (full.width === "container") {
      // Size the plot from the container and let Vega pad for axes and legends.
      const legend = full.encoding?.color?.legend !== null && !!full.encoding?.color?.field;
      const w = Math.max(160, ref.current.clientWidth - 60 - (legend ? 90 : 0));
      full = { ...full, width: w, autosize: { type: "pad", resize: true } };
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    embed(ref.current, full as any, { actions: false, renderer: "svg" })
      .then((res) => {
        if (cancelled) return res.finalize();
        view = res.view;
        onViewRef.current?.(res.view);
      })
      .catch((e) => {
        if (ref.current) ref.current.textContent = `Could not render chart: ${e.message}`;
      });
    return () => {
      cancelled = true;
      view?.finalize();
      onUnmount?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(spec), rows]);
  return <div ref={ref} className={className ?? "chart"} />;
}
