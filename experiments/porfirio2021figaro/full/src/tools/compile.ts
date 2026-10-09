// [tool_1 translate]: interaction_program → compiled_program for the robot.
import { triggerKey, type Behavior, type CompiledProgram, type CompiledRule, type Conditions, type Instruction, type InteractionProgram, type Layout } from "../../shared/types.ts";
import { regionCenter } from "./projection.ts";
import { formatConditions } from "./synthesis.ts";

export class CompileError extends Error {}

function lower(b: Behavior, layout: Layout): Instruction {
  switch (b.kind) {
    case "say":
      return { op: "SAY", text: b.text };
    case "gesture":
      return { op: "GESTURE", gesture: b.gesture };
    case "approach":
      return { op: "APPROACH" };
    case "retreat":
      return { op: "RETREAT" };
    case "moveTo": {
      const c = regionCenter(layout, b.region);
      if (!c) throw new CompileError(`Region "${b.region}" no longer exists in the layout.`);
      return { op: "MOVE", x: Math.round(c.x), y: Math.round(c.y), region: b.region };
    }
  }
}

const specificity = (c: Conditions) => Object.keys(c).length;

function fmtInstr(i: Instruction): string {
  switch (i.op) {
    case "SAY": return `SAY      ${JSON.stringify(i.text)}`;
    case "GESTURE": return `GESTURE  ${i.gesture}`;
    case "MOVE": return `MOVE     ${i.x},${i.y}    ; ${i.region}`;
    case "APPROACH": return "APPROACH human";
    case "RETREAT": return "RETREAT  human";
  }
}

export function compileProgram(program: InteractionProgram, layout: Layout): CompiledProgram {
  const states: Record<string, CompiledRule[]> = {};
  for (const s of program.states) states[s.id] = [];
  for (const t of program.transitions) {
    states[t.from].push({ match: triggerKey(t.trigger), guard: t.conditions, code: t.behaviors.map((b) => lower(b, layout)), next: t.to });
  }
  for (const id in states) states[id].sort((a, b) => specificity(b.guard) - specificity(a.guard));
  const interrupts: CompiledRule[] = program.interrupts
    .map((i) => ({ match: triggerKey(i.trigger), guard: i.conditions, code: i.behaviors.map((b) => lower(b, layout)), next: i.then }))
    .sort((a, b) => specificity(b.guard) - specificity(a.guard));

  const lines: string[] = [`.entry ${program.initial}`, ""];
  if (interrupts.length) {
    lines.push(".interrupts");
    for (const r of interrupts) {
      const g = formatConditions(r.guard);
      lines.push(`  ON ${r.match}${g ? ` IF ${g}` : ""}`);
      r.code.forEach((c) => lines.push(`      ${fmtInstr(c)}`));
      lines.push(`      ${r.next === "resume" ? "RESUME" : `GOTO     ${r.next}`}`);
    }
    lines.push("");
  }
  for (const s of program.states) {
    lines.push(`.state ${s.id}${s.label && s.id !== s.label ? `    ; ${s.label}` : ""}`);
    for (const r of states[s.id]) {
      const g = formatConditions(r.guard);
      lines.push(`  ON ${r.match}${g ? ` IF ${g}` : ""}`);
      r.code.forEach((c) => lines.push(`      ${fmtInstr(c)}`));
      lines.push(`      GOTO     ${r.next}`);
    }
    if (!states[s.id].length) lines.push("  ; (no transitions)");
    lines.push("");
  }
  return { entry: program.initial, states, interrupts, listing: lines.join("\n"), compiledAt: Date.now() };
}
