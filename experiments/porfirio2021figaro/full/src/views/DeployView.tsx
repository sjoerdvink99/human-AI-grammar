// Process 5 — Deploy Interaction.
// interaction_program → [tool_1 translate] compiled_program → [tool_5 execute] robot_motions + robot_utterances.
import { useEffect, useReducer, useRef, useState } from "react";
import type { CompiledProgram, Figurine, JoystickSignal, Project, Utterance } from "../../shared/types.ts";
import { compileProgram, CompileError } from "../tools/compile.ts";
import { RobotRuntime } from "../tools/robot.ts";
import { recognizeGestures } from "../tools/gestures.ts";
import { speak, transcribe } from "../tools/speech.ts";
import { classifySpeech } from "../api.ts";
import { Code } from "../components/Code.tsx";
import { Tabletop } from "../components/Tabletop.tsx";
import { Joystick } from "../components/Joystick.tsx";
import { SpeakControls } from "../components/SpeakControls.tsx";
import { ProgramGraph } from "../components/ProgramGraph.tsx";
import type { Pose } from "../tools/markers.ts";

interface Props {
  project: Project;
  onCompiled: (c: CompiledProgram) => void;
}

export function DeployView({ project, onCompiled }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [, rerender] = useReducer((x: number) => x + 1, 0);
  const rt = useRef<RobotRuntime | null>(null);
  const [running, setRunning] = useState(false);
  const [hearing, setHearing] = useState<string | null>(null);
  const signals = useRef<JoystickSignal[]>([]);
  const lastGestureT = useRef(-1);
  const t0 = useRef(performance.now());
  const startPoses = useRef<Record<Figurine, Pose>>({
    human: { x: project.layout.width * 0.2, y: project.layout.height * 0.5, theta: 0 },
    robot: { x: project.layout.width * 0.8, y: project.layout.height * 0.5, theta: Math.PI },
  });

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    const loop = (t: number) => {
      rt.current?.update(t - last);
      last = t;
      rerender();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [running]);
  useEffect(() => () => { rt.current?.stop(); window.speechSynthesis?.cancel(); }, []);

  if (!project.program || !project.projectedLayout) return <div className="view"><p className="empty">Synthesize a program first (step 4).</p></div>;
  const projected = project.projectedLayout;
  const programOutdated = project.compiled && project.compiled.compiledAt < project.program.synthesizedAt;

  const compile = () => {
    try {
      setError(null);
      onCompiled(compileProgram(project.program!, project.layout)); // [tool_1 translate]
    } catch (e) {
      setError(e instanceof CompileError ? e.message : String(e));
    }
  };

  const run = () => {
    if (!project.compiled) return;
    rt.current?.stop();
    const r = new RobotRuntime(project.compiled, { layout: project.layout, robot: startPoses.current.robot, human: startPoses.current.human, speak, onChange: rerender });
    rt.current = r;
    signals.current = [];
    lastGestureT.current = -1;
    t0.current = performance.now();
    setRunning(true);
    r.start(); // [tool_5 execute]
  };
  const halt = () => {
    rt.current?.stop();
    window.speechSynthesis?.cancel();
    setRunning(false);
  };

  const r = rt.current;
  const poses: Record<Figurine, Pose> = r ? { human: r.human, robot: r.robot } : startPoses.current;

  const onPose = (who: Figurine, p: Pose) => {
    if (r && running) {
      if (who === "human") r.setHuman(p);
    } else {
      startPoses.current = { ...startPoses.current, [who]: p };
    }
    rerender();
  };
  const onSignal = (s: Omit<JoystickSignal, "t">) => {
    if (!r || !running) return;
    signals.current.push({ t: Math.round(performance.now() - t0.current), ...s });
    for (const g of recognizeGestures(signals.current)) {
      if (g.figurine === "human" && g.t > lastGestureT.current) {
        lastGestureT.current = g.t;
        r.trigger(`gesture:${g.gesture}`);
      }
    }
  };
  const onUtterance = async (u: Utterance) => {
    if (!r || !running) return;
    setHearing("transcribing…");
    const [tr] = await transcribe([u]);
    if (!tr.text) { setHearing("(nothing heard)"); return; }
    setHearing(`“${tr.text}” → classifying…`);
    try {
      const [label] = await classifySpeech([tr], project.categories);
      setHearing(`“${tr.text}” → ${label.category} (${Math.round(label.confidence * 100)}%)`);
      if (label.category !== "unknown") r.trigger(`speech:${label.category}`);
      else r.log.push({ t: 0, kind: "ignored", text: `speech not understood: “${tr.text}”` });
    } catch (e: any) {
      setHearing(`classifier error: ${e.message ?? e}`);
    }
  };

  const overlay = (ctx: CanvasRenderingContext2D) => {
    if (!r) return;
    const lines: string[] = [];
    if (r.gesture) lines.push(`✋ ${r.gesture}`);
    if (r.speech) lines.push(`💬 ${r.speech}`);
    if (!lines.length) return;
    ctx.save();
    ctx.font = "14px system-ui, sans-serif";
    const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 16;
    const h = lines.length * 18 + 10;
    const x = Math.min(Math.max(r.robot.x - w / 2, 4), projected.width - w - 4);
    const y = Math.max(r.robot.y - 34 - h, 4);
    ctx.fillStyle = "rgba(250,250,245,0.95)";
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#111";
    lines.forEach((l, i) => ctx.fillText(l, x + 8, y + 20 + i * 18));
    ctx.restore();
  };

  return (
    <div className="view">
      <h2>5 · Deploy the interaction</h2>
      <div className="toolbar">
        <button className="primary" onClick={compile}>{project.compiled ? "Re-compile for robot" : "Compile for robot"}</button>
        {programOutdated && <span className="hint warn">The program was re-synthesized after the last compile.</span>}
        {project.compiled && !running && <button className="primary" onClick={run}>▶ Run on robot</button>}
        {running && <button className="stop" onClick={halt}>■ Stop robot</button>}
        {error && <span className="error inline">{error}</span>}
      </div>
      {project.compiled && (
        <div className="two-col wide-left">
          <section>
            <div className={`tabletop-frame ${running ? "running" : ""}`}>
              <Tabletop projected={projected} poses={poses} movable={running ? ["human"] : ["human", "robot"]} onPose={onPose} overlay={overlay} />
            </div>
            <p className="hint">
              {running
                ? "You play the human: move the blue figurine, use its controller, and speak. The robot (orange) runs the compiled program."
                : "Place the figurines where the interaction starts, then press Run."}
            </p>
            <div className="controllers">
              <Joystick figurine="human" onSignal={onSignal} />
              <div className="grow">
                <SpeakControls speakers={["human"]} disabled={!running} now={() => Math.round(performance.now() - t0.current)} onUtterance={onUtterance} />
                {hearing && <p className="hint">Heard: {hearing}</p>}
              </div>
            </div>
            <h3>Compiled program</h3>
            <Code text={project.compiled.listing} />
          </section>
          <aside>
            <h3>Robot state: <code>{r?.state ?? project.compiled.entry}</code> {r?.busy && <span className="tag">acting</span>}</h3>
            <ProgramGraph program={project.program} current={r?.state} />
            <h3>Robot log</h3>
            <ul className="log">
              {(r?.log ?? []).slice(-40).reverse().map((l, i) => (
                <li key={i} className={l.kind}><span className="t">{(l.t / 1000).toFixed(1)}</span> {l.kind}: {l.text}</li>
              ))}
            </ul>
            <h3>Robot utterances ({r?.utterances.length ?? 0}) · motions ({r?.motions.length ?? 0})</h3>
            <ul className="log">
              {(r?.utterances ?? []).map((u, i) => <li key={i}><span className="t">{(u.t / 1000).toFixed(1)}</span> “{u.text}”</li>)}
            </ul>
          </aside>
        </div>
      )}
    </div>
  );
}
