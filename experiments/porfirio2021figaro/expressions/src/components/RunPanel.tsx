import { useEffect, useRef, useState } from 'react';
import type { CompiledProgram, Figurine, InteractionProgram, Layout, Point, RobotUtterance } from '../types';
import { Tabletop, PathLine } from './Tabletop';
import { CodeView } from './CodeView';
import { ProgramGraph } from './ProgramGraph';
import { RobotRuntime } from '../pipeline/runtime';
import { regionAt } from '../pipeline/geometry';

function regionCenter(layout: Layout, name: string): Point | null {
  const r = layout.regions.find((x) => x.name === name);
  return r ? { x: r.x + r.w / 2, y: r.y + r.h / 2 } : null;
}

function animate(from: Point, path: Point[], set: (p: Point) => void, ms = 1400): Promise<void> {
  const pts = [from, ...path];
  return new Promise((resolve) => {
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.max(0, Math.min(1, (now - t0) / ms));
      const f = k * (pts.length - 1);
      const i = Math.min(pts.length - 2, Math.floor(f));
      const u = f - i;
      const a = pts[i];
      const b = pts[i + 1] ?? a;
      set({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
      if (k < 1) requestAnimationFrame(step);
      else resolve();
    };
    requestAnimationFrame(step);
  });
}

function speak(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return setTimeout(resolve, 1200);
    const u = new SpeechSynthesisUtterance(text);
    const fallback = setTimeout(resolve, 600 + text.length * 90);
    u.onend = () => {
      clearTimeout(fallback);
      resolve();
    };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  });
}

/** Process 5: [tool_1 translate] compile, [tool_5 execute] on the simulated robot. */
export function RunPanel({
  layout,
  projected,
  program,
  compiled,
  onCompile,
  stale,
}: {
  layout: Layout;
  projected: string;
  program: InteractionProgram | null;
  compiled: CompiledProgram | null;
  onCompile: () => void;
  stale: boolean;
}) {
  const [pos, setPos] = useState<Record<Figurine, Point>>(layout.start);
  const [badge, setBadge] = useState<string | undefined>();
  const [bubble, setBubble] = useState<string | undefined>();
  const [state, setState] = useState<string | undefined>();
  const [waiting, setWaiting] = useState<string[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [motions, setMotions] = useState<Point[][]>([]); // robot_motions_1
  const [utterances, setUtterances] = useState<RobotUtterance[]>([]); // robot_utterances_1
  const [running, setRunning] = useState(false);
  const rt = useRef<RobotRuntime | null>(null);
  const posRef = useRef(pos);
  posRef.current = pos;

  useEffect(() => () => rt.current?.stop(), []);

  const examplesFor = (key: string) =>
    program?.edges.find((e) => e.from === state && e.key === key)?.examples[0];

  const run = async () => {
    if (!compiled) return;
    rt.current?.stop();
    setPos(layout.start);
    setLog([]);
    setMotions([]);
    setUtterances([]);
    setBadge(undefined);
    setBubble(undefined);
    const runtime = new RobotRuntime(compiled, {
      move: async (region, path) => {
        const target = regionCenter(layout, region);
        const pts = path && path.length > 1 ? path : target ? [target] : [];
        if (!pts.length) return;
        setMotions((m) => [...m, [posRef.current.robot, ...pts]]);
        await animate(posRef.current.robot, pts, (p) => setPos((x) => ({ ...x, robot: p })));
      },
      gesture: async (name) => {
        setBadge(name);
        await new Promise((r) => setTimeout(r, 1100));
        setBadge(undefined);
      },
      say: async (label, text) => {
        setBubble(text);
        setUtterances((u) => [...u, { t: Date.now(), label, text }]);
        await speak(text);
        setBubble(undefined);
      },
      onState: (s, w) => {
        setState(s);
        setWaiting(w);
        setRunning(runtime.running);
      },
      onLog: (l) => setLog((x) => [...x, l]),
    });
    rt.current = runtime;
    setRunning(true);
    await runtime.start();
    setRunning(runtime.running);
  };

  const fireHuman = async (key: string) => {
    if (!waiting.includes(key)) return;
    setWaiting([]); // no double-firing while the human figurine animates
    const m = key.match(/^human\.move\((.*)\)$/);
    if (m) {
      const c = regionCenter(layout, m[1]);
      if (c) await animate(posRef.current.human, [c], (p) => setPos((x) => ({ ...x, human: p })), 700);
    }
    await rt.current?.humanEvent(key);
    setRunning(rt.current?.running ?? false);
  };

  return (
    <div className="split">
      <div className="table-col">
        <Tabletop
          layout={layout}
          projected={projected}
          draggable={running}
          onFigurineMove={(fig, p, down) => {
            if (fig !== 'human') return;
            setPos((x) => ({ ...x, human: p }));
            if (!down) {
              const key = `human.move(${regionAt(layout, p)})`;
              if (waiting.includes(key)) void rt.current?.humanEvent(key);
            }
          }}
          figurines={{
            human: { p: pos.human },
            robot: { p: pos.robot, badge, bubble },
          }}
        >
          {motions.map((m, i) => (
            <PathLine key={i} points={m} cls="trail robot" />
          ))}
        </Tabletop>
        <p className="hint">
          You play the human: use the buttons, or drag H into a region when the robot waits for a move. The robot
          follows the compiled program.
        </p>
        {program && <ProgramGraph program={program} active={state} />}
      </div>
      <aside className="side">
        <h3>Run on robot</h3>
        <div className="row">
          <button onClick={onCompile} disabled={!program}>
            {compiled ? 'Recompile' : 'Compile program'}
          </button>
          <button className="primary" onClick={run} disabled={!compiled}>
            ▶ {running ? 'Restart' : 'Run'}
          </button>
          {running && (
            <button
              className="ghost"
              onClick={() => {
                rt.current?.stop();
                setRunning(false);
                setWaiting([]);
              }}
            >
              ■ Stop
            </button>
          )}
        </div>
        {!program && <p className="warn">Synthesize a program first.</p>}
        {stale && compiled && <p className="warn">The program changed since it was compiled — recompile.</p>}
        {running && (
          <div className="waiting">
            <h4>{waiting.length ? `Robot waits in ${state} for:` : `Robot is acting (${state})…`}</h4>
            {waiting.map((k) => (
              <button key={k} className="event-btn" onClick={() => fireHuman(k)}>
                {k}
                {examplesFor(k) && <small>“{examplesFor(k)}”</small>}
              </button>
            ))}
          </div>
        )}
        {log.length > 0 && (
          <>
            <h4>Execution log</h4>
            <ol className="log">
              {log.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ol>
          </>
        )}
        {utterances.length > 0 && (
          <>
            <h4>Robot utterances</h4>
            <ul className="robot-utts">
              {utterances.map((u, i) => (
                <li key={i}>
                  <span className="chip say">{u.label}</span> “{u.text}”
                  <button className="ghost small" onClick={() => speak(u.text)}>
                    ▶
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {compiled && (
          <>
            <h4>Compiled program</h4>
            <CodeView source={compiled.source} />
          </>
        )}
      </aside>
    </div>
  );
}
