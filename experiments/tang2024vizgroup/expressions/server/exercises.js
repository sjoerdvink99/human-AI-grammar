// Exercises and their unit tests. Student code defines a function named `fn` in each exercise.
import vm from 'node:vm';

export const EXERCISES = [
  {
    id: 'ex1', title: 'Sum of evens', fn: 'sumEvens',
    prompt: 'Write sumEvens(nums) returning the sum of the even numbers in the array.',
    tests: [
      { name: 'empty array', args: [[]], expected: 0 },
      { name: 'mixed numbers', args: [[1, 2, 3, 4]], expected: 6 },
      { name: 'negatives', args: [[-2, -3, 5]], expected: -2 },
      { name: 'all odd', args: [[1, 3, 5]], expected: 0 },
    ],
  },
  {
    id: 'ex2', title: 'Palindrome', fn: 'isPalindrome',
    prompt: 'Write isPalindrome(s) ignoring case and non-letters.',
    tests: [
      { name: 'simple', args: ['racecar'], expected: true },
      { name: 'mixed case', args: ['Level'], expected: true },
      { name: 'punctuation', args: ['A man, a plan, a canal: Panama'], expected: true },
      { name: 'not palindrome', args: ['hello'], expected: false },
    ],
  },
  {
    id: 'ex3', title: 'Word frequencies', fn: 'wordFreq',
    prompt: 'Write wordFreq(text) returning an object mapping lowercase words to counts.',
    tests: [
      { name: 'single word', args: ['hi'], expected: { hi: 1 } },
      { name: 'repeats', args: ['a b a'], expected: { a: 2, b: 1 } },
      { name: 'case-insensitive', args: ['Go go GO'], expected: { go: 3 } },
      { name: 'empty string', args: [''], expected: {} },
    ],
  },
];

export const exerciseById = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));

const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(v) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  }
  return v;
}

/** tool_1 execute: run one submission against its exercise's tests. */
export function runTests(submission) {
  const ex = exerciseById[submission.exerciseId];
  if (!ex) throw new Error(`unknown exercise ${submission.exerciseId}`);
  const failures = [];
  let passed = 0;
  let compileError = null;
  const ctx = vm.createContext({});
  try {
    vm.runInContext(`${submission.code}\n;globalThis.__fn = typeof ${ex.fn} === 'function' ? ${ex.fn} : undefined;`, ctx, { timeout: 200 });
    if (typeof ctx.__fn !== 'function') compileError = `function ${ex.fn} is not defined`;
  } catch (e) {
    compileError = `${e.name}: ${e.message}`;
  }
  for (const t of ex.tests) {
    if (compileError) { failures.push({ test: t.name, error: compileError }); continue; }
    try {
      ctx.__args = JSON.parse(JSON.stringify(t.args));
      const got = vm.runInContext('__fn(...__args)', ctx, { timeout: 200 });
      if (same(got, t.expected)) passed++;
      else failures.push({ test: t.name, error: `expected ${JSON.stringify(t.expected)}, got ${JSON.stringify(got)}` });
    } catch (e) {
      failures.push({ test: t.name, error: `${e.name}: ${e.message}` });
    }
  }
  return {
    submissionId: submission.id,
    studentId: submission.studentId,
    groupId: submission.groupId,
    exerciseId: submission.exerciseId,
    passed,
    total: ex.tests.length,
    failures,
    t: submission.t,
  };
}
