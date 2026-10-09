// [tool_5 translate]: design record → visual (Vega-Lite rendering inside a device frame).
import { useEffect, useRef, useState } from 'react';
import embed from 'vega-embed';
import type { Design } from '../types';
import { cleanSpec } from '../engine/rules';

interface Props {
  design: Design;
  /** Displayed frame width in px; the chart is rendered at device size and scaled down. */
  displayWidth?: number;
  showFrame?: boolean;
}

export function ChartView({ design, displayWidth, showFrame = true }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const { width: dw, height: dh } = design.device;
  const scale = displayWidth ? Math.min(1, displayWidth / dw) : 1;

  useEffect(() => {
    if (!ref.current) return;
    let finalize: (() => void) | undefined;
    const spec = {
      $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
      ...cleanSpec(design.spec),
      data: { values: design.data.rows },
      background: 'white',
    };
    setError(null);
    embed(ref.current, spec as never, { actions: false, renderer: 'svg' })
      .then((r) => (finalize = () => r.finalize()))
      .catch((e: Error) => setError(e.message));
    return () => finalize?.();
  }, [design.spec, design.data]);

  return (
    <div className="device-outer" style={{ width: dw * scale, height: dh * scale }}>
      <div
        className={showFrame ? 'device-frame' : 'device-frame bare'}
        style={{ width: dw, height: dh, transform: `scale(${scale})` }}
      >
        <div ref={ref} />
        {error && <div className="error">Render error: {error}</div>}
      </div>
    </div>
  );
}
