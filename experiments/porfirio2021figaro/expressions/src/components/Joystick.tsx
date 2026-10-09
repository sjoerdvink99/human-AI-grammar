import { useEffect, useRef, useState } from 'react';

/** On-screen joystick producing joystick_signals (x, y in [-1, 1]); arrow keys work too. */
export function Joystick({ onChange, enabled }: { onChange: (x: number, y: number) => void; enabled: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState({ x: 0, y: 0 });
  const keys = useRef(new Set<string>());
  const set = (x: number, y: number) => {
    setV({ x, y });
    onChange(x, y);
  };
  const fromEvent = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * 2 - 1;
    let y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    const m = Math.hypot(x, y);
    if (m > 1) {
      x /= m;
      y /= m;
    }
    set(+x.toFixed(2), +y.toFixed(2));
  };
  useEffect(() => {
    if (!enabled) return;
    const apply = () => {
      const k = keys.current;
      set((k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0), (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0));
    };
    const down = (e: KeyboardEvent) => {
      if (!e.key.startsWith('Arrow') || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      e.preventDefault();
      keys.current.add(e.key);
      apply();
    };
    const up = (e: KeyboardEvent) => {
      if (!e.key.startsWith('Arrow')) return;
      keys.current.delete(e.key);
      apply();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  return (
    <div className="joystick-wrap">
      <div
        ref={ref}
        className={`joystick ${enabled ? '' : 'disabled'}`}
        onPointerDown={(e) => {
          if (!enabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          fromEvent(e);
        }}
        onPointerMove={(e) => {
          if (enabled && e.buttons) fromEvent(e);
        }}
        onPointerUp={() => set(0, 0)}
      >
        <span className="jl up">nod</span>
        <span className="jl down">bow</span>
        <span className="jl left">point</span>
        <span className="jl right">point</span>
        <div className="knob" style={{ left: `${50 + v.x * 38}%`, top: `${50 - v.y * 38}%` }} />
      </div>
      <small>shake left↔right = wave · arrow keys work</small>
    </div>
  );
}
