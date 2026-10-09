// Deterministic stand-in for the model (MOCK_MODEL=1), used for offline UI walkthroughs and tests.
// Not used in normal operation.

/** @param {{system:string, user:string}} prompt */
export function mockModel(prompt) {
  const u = prompt.user;
  if (u.includes('Respond with JSON exactly')) {
    const m = /SENTENCES WITH ERRORS\nSentence (\d+): (.*)/.exec(u);
    const idx = m ? Number(m[1]) : 0;
    const sentence = m ? m[2].replace(/\[([^\[\]]+?)\s*\(\$N\d+\)\]/g, '$1') : '';
    return JSON.stringify({ sentences: [{ index: idx, sentence }] });
  }
  if (u.includes('Markdown outline')) return '### Outline\n- Main point\n  - detail one\n  - detail two\n- Second point';
  if (u.includes('in exactly ONE sentence')) return '[Water ($N1)] [evaporates into ($R, $N1, $N2, $H)] [the atmosphere ($N2)].';
  const next = Number(/from \$N(\d+) upward/.exec(u)?.[1] ?? 10);
  if (u.includes('SENTENCE WHERE THE CONCEPT APPEARS') || u.includes('Tell me more')) {
    const id = Number(/existing id \(\$N(\d+)\)/.exec(u)?.[1] ?? 1);
    return `[It ($N${id})] [is shaped by ($R, $N${next}, $N${id}, $H)] [temperature ($N${next})].`;
  }
  if (u.includes('Write ONE more paragraph')) {
    return `[Climate change ($N${next})] [intensifies ($R, $N${next}, $N${next + 1}, $H)] [the cycle ($N${next + 1})].`;
  }
  return `[Water ($N1)] [evaporates into ($R, $N1, $N2, $H)] [the atmosphere ($N2)], where [it ($N1)] [forms ($R, $N1, $N3, $L)] [clouds ($N3)]. [Sunlight ($N4)] is important.

[Clouds ($N3)] [release ($R, $N3, $N5, $H)] [precipitation ($N5)], which [returns to ($R, $N5, $N6, $H)] [the oceans ($N6)] and [feeds ($R, $N5, $N9, $L)] rivers.`;
}
