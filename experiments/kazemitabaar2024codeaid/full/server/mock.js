// Deterministic stand-in for callModel, used by tests and `npm run dev:mock` (MOCK_MODEL=1).
const FIXED = `#include <stdio.h>

int main(void) {
    int sum = 0;
    for (int i = 1; i <= 10; i++) {
        sum += i;
    }
    printf("%d\\n", sum);
    return 0;
}`;

export function mockModel({ schema, prompt }) {
  const keys = Object.keys(schema.properties);
  const has = (k) => keys.includes(k);
  if (has('followups')) return { answer: 'A **for loop** repeats a block. Example:\n```c\nfor(;;){}\n```', code: FIXED, functions: ['printf', 'notafunction'], followups: ['What is a while loop?', 'How do I break out of a loop?', 'What does i++ do?'] };
  if (has('annotated_pseudocode')) return { annotated_pseudocode: 'set sum to zero ||| Start an accumulator.\nrepeat for i from 1 to 10 ||| A counting loop.\n  add i to sum ||| Accumulate.\nprint sum ||| Uses printf.' };
  if (has('marked_answer')) return { marked_answer: 'A [[for loop]] repeats code; use [[printf]] to print.' };
  if (has('explained_code')) {
    const code = (prompt.match(/```c\n([\s\S]*?)\n```/) || [, ''])[1];
    return { explained_code: code.split('\n').map((l, i) => (i === 0 ? `${l} /*@ First line explained @*/` : l)).join('\n'), summary: 'It does something.', functions: ['printf'] };
  }
  if (has('fixed_code') && has('summary')) return { fixed_code: FIXED, summary: 'The loop bound and the print are wrong.' };
  if (has('fixed_code')) return { fixed_code: FIXED, suggestions: ['Check the loop bound.', 'Print the sum.'] };
  if (has('annotated_code')) {
    const code = (prompt.match(/```c\n([\s\S]*?)\n```/) || [, ''])[1];
    return { annotated_code: code.replace(/\/\*#(\d+) (ADDED|REMOVED|MODIFIED)\*\//g, '/*#$1 $2: Think about what this line should do.*/') };
  }
  if (has('subgoals')) return { subgoals: ['Read input', 'Compute', 'Print'], pseudocode: 'read n\nloop\nprint' };
  if (has('documentation')) return { documentation: 'Docs for the keyword.' };
  if (has('explanation')) return { code: 'int x = 0;', explanation: 'Example.' };
  if (has('code') && has('answer')) return { answer: 'Line 3 is suspicious.', code: FIXED, functions: ['printf'] };
  if (has('code')) return { code: FIXED, functions: ['printf'] };
  return { answer: 'Mock follow-up answer.' };
}
