import { useEffect, useRef, useState } from "react";
import embed from "vega-embed";

export default function VegaChart({ spec }: { spec: Record<string, any> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let view: { finalize: () => void } | undefined;
    let cancelled = false;
    if (ref.current) {
      embed(ref.current, spec as any, { actions: { export: true, source: false, compiled: false, editor: false }, renderer: "svg" })
        .then((r) => {
          if (cancelled) r.view.finalize();
          else view = r.view;
          setErr(null);
        })
        .catch((e) => setErr(String(e)));
    }
    return () => {
      cancelled = true;
      view?.finalize();
    };
  }, [JSON.stringify(spec)]); // eslint-disable-line
  return (
    <>
      <div ref={ref} className="vega" />
      {err && <div className="error small">{err}</div>}
    </>
  );
}
