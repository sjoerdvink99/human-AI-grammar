import type { CompiledProgram, CompiledTransition, InteractionProgram } from '../types';

/**
 * [tool_1 translate] interaction_program_1 -> compiled_program_1
 * Each state becomes 'wait' (robot waits for a human event, optionally with a
 * timeout fallback to its own action), 'act' (robot acts) or 'end'.
 */
export function compileProgram(program: InteractionProgram): CompiledProgram {
  const states: CompiledProgram['states'] = {};
  const initial = program.nodes.find((n) => n.initial)?.id ?? 'S0';
  const lines: string[] = ['program interaction {', `  initial ${initial}`];
  for (const n of program.nodes) {
    const out = program.edges.filter((e) => e.from === n.id);
    const human = out.filter((e) => e.event.actor === 'human');
    const robot = [...out.filter((e) => e.event.actor === 'robot')].sort((a, b) => b.support - a.support);
    const transitions: CompiledTransition[] = [];
    for (const e of human) transitions.push({ on: e.key, next: e.to });
    const best = robot[0];
    const robotDo = best
      ? {
          action: best.event.action,
          arg: best.event.arg,
          text: best.examples[0] ?? best.event.text,
          path: best.event.path,
        }
      : undefined;
    let kind: 'wait' | 'act' | 'end';
    if (!out.length) kind = 'end';
    else if (human.length) {
      kind = 'wait';
      if (robotDo) transitions.push({ on: 'timeout', do: robotDo, next: best.to });
    } else {
      kind = 'act';
      transitions.push({ do: robotDo, next: best.to });
    }
    states[n.id] = { final: n.final, kind, transitions };

    lines.push('');
    if (kind === 'end') {
      lines.push(`  state ${n.id} end`);
      continue;
    }
    lines.push(`  state ${n.id} ${kind}${n.final ? ' final' : ''} {`);
    for (const t of transitions) {
      const act = t.do ? `do robot.${t.do.action}(${t.do.arg})${t.do.text ? ` "${t.do.text.replace(/"/g, "'")}"` : ''} ` : '';
      if (t.on === 'timeout') lines.push(`    after 4s ${act}-> ${t.next}`);
      else if (t.on) lines.push(`    on ${t.on} -> ${t.next}`);
      else lines.push(`    ${act}-> ${t.next}`);
    }
    lines.push('  }');
  }
  lines.push('}');
  return { initial, states, source: lines.join('\n') };
}
