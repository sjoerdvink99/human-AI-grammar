// Programming exercises with unit tests (input to tool_1) and, for the simulator, code variants
// ordered from early buggy attempts to a correct solution.

export const EXERCISES = [
  {
    id: 'ex1',
    title: 'Sum of even numbers',
    fnName: 'sumEvens',
    prompt: 'Write sumEvens(arr) that returns the sum of the even numbers in arr.',
    starter: 'function sumEvens(arr) {\n  // your code\n}\n',
    tests: [
      { name: 'empty array', args: [[]], expected: 0 },
      { name: 'mixed numbers', args: [[1, 2, 3, 4]], expected: 6 },
      { name: 'negative evens', args: [[-2, 3, -4]], expected: -6 },
      { name: 'no evens', args: [[1, 7, 9]], expected: 0 },
    ],
    variants: [
      'function sumEvens(arr) {\n  let s = 0;\n  for (let i = 1; i < arr.length; i++) if (arr[i] % 2 === 0) s += arr[i];\n  return s;\n}',
      'function sumEvens(arr) {\n  let s;\n  for (const x of arr) if (x % 2 === 0) s += x;\n  return s;\n}',
      'function sumEvens(arr) {\n  let s = 0;\n  for (const x of arr) if (x % 2 === 1) s += x;\n  return s;\n}',
      'function sumEvens(arr) {\n  let s = 0;\n  for (const x of arr) if (x % 2 === 0) s += x;\n  return s;\n}',
    ],
  },
  {
    id: 'ex2',
    title: 'Palindrome check',
    fnName: 'isPalindrome',
    prompt: 'Write isPalindrome(s) that ignores case and non-alphanumeric characters.',
    starter: 'function isPalindrome(s) {\n  // your code\n}\n',
    tests: [
      { name: 'simple word', args: ['level'], expected: true },
      { name: 'mixed case', args: ['RaceCar'], expected: true },
      { name: 'punctuation', args: ['A man, a plan, a canal: Panama'], expected: true },
      { name: 'not palindrome', args: ['hello'], expected: false },
    ],
    variants: [
      'function isPalindrome(s) {\n  return s === s.reverse();\n}',
      'function isPalindrome(s) {\n  return s === s.split("").reverse().join("");\n}',
      'function isPalindrome(s) {\n  const t = s.toLowerCase();\n  return t === t.split("").reverse().join("");\n}',
      'function isPalindrome(s) {\n  const t = s.toLowerCase().replace(/[^a-z0-9]/g, "");\n  return t === t.split("").reverse().join("");\n}',
    ],
  },
  {
    id: 'ex3',
    title: 'FizzBuzz list',
    fnName: 'fizzBuzz',
    prompt: 'Write fizzBuzz(n) returning an array of strings for 1..n ("Fizz", "Buzz", "FizzBuzz" or the number).',
    starter: 'function fizzBuzz(n) {\n  // your code\n}\n',
    tests: [
      { name: 'n = 1', args: [1], expected: ['1'] },
      { name: 'fizz at 3', args: [3], expected: ['1', '2', 'Fizz'] },
      { name: 'buzz at 5', args: [5], expected: ['1', '2', 'Fizz', '4', 'Buzz'] },
      { name: 'fizzbuzz at 15', args: [15], expected: ['1', '2', 'Fizz', '4', 'Buzz', 'Fizz', '7', '8', 'Fizz', 'Buzz', '11', 'Fizz', '13', '14', 'FizzBuzz'] },
    ],
    variants: [
      'function fizzBuzz(n) {\n  const r = [];\n  for (let i = 0; i < n; i++) r.push(String(i));\n  return r;\n}',
      'function fizzBuzz(n) {\n  const r = [];\n  for (let i = 1; i <= n; i++) {\n    if (i % 3 === 0) r.push("Fizz");\n    else if (i % 5 === 0) r.push("Buzz");\n    else if (i % 15 === 0) r.push("FizzBuzz");\n    else r.push(String(i));\n  }\n  return r;\n}',
      'function fizzBuzz(n) {\n  const r = [];\n  for (let i = 1; i <= n; i++) {\n    if (i % 15 === 0) r.push("FizzBuzz");\n    else if (i % 3 === 0) r.push("Fizz");\n    else if (i % 5 === 0) r.push("Buzz");\n    else r.push(String(i));\n  }\n  return r;\n}',
    ],
  },
  {
    id: 'ex4',
    title: 'Flatten nested arrays',
    fnName: 'flatten',
    prompt: 'Write flatten(arr) that flattens arbitrarily nested arrays (use recursion, not Array.prototype.flat).',
    starter: 'function flatten(arr) {\n  // your code\n}\n',
    tests: [
      { name: 'already flat', args: [[1, 2, 3]], expected: [1, 2, 3] },
      { name: 'one level', args: [[1, [2, 3]]], expected: [1, 2, 3] },
      { name: 'deep nesting', args: [[1, [2, [3, [4]]]]], expected: [1, 2, 3, 4] },
      { name: 'empty arrays', args: [[[], [1, []]]], expected: [1] },
    ],
    variants: [
      'function flatten(arr) {\n  return flatten(arr);\n}',
      'function flatten(arr) {\n  const r = [];\n  for (const x of arr) {\n    if (Array.isArray(x)) r.push(...x);\n    else r.push(x);\n  }\n  return r;\n}',
      'function flatten(arr) {\n  const r = [];\n  for (const x of arr) {\n    if (Array.isArray(x)) r.push(flatten(x));\n    else r.push(x);\n  }\n  return r;\n}',
      'function flatten(arr) {\n  const r = [];\n  for (const x of arr) {\n    if (Array.isArray(x)) r.push(...flatten(x));\n    else r.push(x);\n  }\n  return r;\n}',
    ],
  },
];

export const TOTAL_TESTS = EXERCISES.reduce((n, e) => n + e.tests.length, 0);
export const exerciseById = (id) => EXERCISES.find((e) => e.id === id);
