import { useEffect, useRef, useState } from 'react';
import embed from 'vega-embed';

export function VegaView({ spec, height }: { spec: unknown; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!ref.current || !spec) return;
    let finalize: (() => void) | undefined;
    let cancelled = false;
    setError(null);
    const s: any = { ...(spec as object) };
    if (height && !s.height) s.height = height;
    embed(ref.current, s, { actions: { export: true, source: false, compiled: false, editor: false }, renderer: 'canvas' })
      .then((r) => {
        if (cancelled) r.finalize();
        else finalize = r.finalize;
      })
      .catch((e) => !cancelled && setError(String(e.message ?? e)));
    return () => {
      cancelled = true;
      finalize?.();
    };
  }, [spec, height]);
  return (
    <div className="vega-view">
      {error && <div className="error-box">Chart error: {error}</div>}
      <div ref={ref} style={{ width: '100%' }} />
    </div>
  );
}
