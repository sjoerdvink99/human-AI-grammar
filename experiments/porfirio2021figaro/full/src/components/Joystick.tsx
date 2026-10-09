// On-screen stand-in for a figurine's joystick controller: two buttons and an analog stick.
import { useRef, useState } from "react";
import type { Figurine, JoystickSignal } from "../../shared/types.ts";

interface Props {
  figurine: Figurine;
  onSignal: (s: Omit<JoystickSignal, "t">) => void;
}

export function Joystick({ figurine, onSignal }: Props) {
  const [stick, setStick] = useState({ x: 0, y: 0 });
  const padRef = useRef<HTMLDivElement>(null);
  const active = useRef(false);
  const last = useRef(0);
  const R = 40;

  const emitStick = (x: number, y: number, force = false) => {
    setStick({ x, y });
    const now = performance.now();
    if (!force && now - last.current < 40) return;
    last.current = now;
    onSignal({ figurine, button: null, pressed: false, stickX: round(x), stickY: round(y) });
  };
  const fromEvent = (e: React.PointerEvent) => {
    const r = padRef.current!.getBoundingClientRect();
    let x = (e.clientX - (r.left + r.width / 2)) / R;
    let y = -(e.clientY - (r.top + r.height / 2)) / R;
    const m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    return { x, y };
  };
  const btn = (b: "A" | "B") => ({
    onPointerDown: () => onSignal({ figurine, button: b, pressed: true, stickX: stick.x, stickY: stick.y }),
    onPointerUp: () => onSignal({ figurine, button: b, pressed: false, stickX: stick.x, stickY: stick.y }),
    onPointerLeave: (e: React.PointerEvent) => { if (e.buttons) onSignal({ figurine, button: b, pressed: false, stickX: stick.x, stickY: stick.y }); },
  });

  return (
    <div className={`joystick ${figurine}`}>
      <div className="joystick-title">{figurine} controller</div>
      <div className="joystick-body">
        <div
          ref={padRef}
          className="stick-pad"
          onPointerDown={(e) => { active.current = true; (e.target as HTMLElement).setPointerCapture(e.pointerId); const p = fromEvent(e); emitStick(p.x, p.y); }}
          onPointerMove={(e) => { if (active.current) { const p = fromEvent(e); emitStick(p.x, p.y); } }}
          onPointerUp={() => { active.current = false; emitStick(0, 0, true); }}
        >
          <div className="stick-knob" style={{ transform: `translate(${stick.x * R}px, ${-stick.y * R}px)` }} />
        </div>
        <div className="buttons">
          <button className="pad-btn" title="tap: wave · hold: beckon" {...btn("A")}>A</button>
          <button className="pad-btn" title="point" {...btn("B")}>B</button>
        </div>
      </div>
      <div className="hint">A tap = wave · A hold = beckon · B = point · stick ↕ = nod · ↔ = shake head</div>
    </div>
  );
}

const round = (v: number) => Math.round(v * 100) / 100;
