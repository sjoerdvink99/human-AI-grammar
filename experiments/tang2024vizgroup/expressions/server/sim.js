// Deterministic classroom replay: the input source of code_submissions and chat_messages.
export const GROUPS = [
  { id: 'g1', name: 'Group 1', students: ['ada', 'ben', 'cleo'] },
  { id: 'g2', name: 'Group 2', students: ['dev', 'eli', 'fay'] },
  { id: 'g3', name: 'Group 3', students: ['gus', 'hana', 'ivo'] },
  { id: 'g4', name: 'Group 4', students: ['jae', 'kim', 'lu'] },
];
export const STUDENTS = Object.fromEntries(
  GROUPS.flatMap((g) => g.students.map((s) => [s, { id: s, name: s[0].toUpperCase() + s.slice(1), groupId: g.id }])),
);

export const CODE = {
  ex1: {
    ok: 'function sumEvens(nums) {\n  let s = 0;\n  for (const n of nums) if (n % 2 === 0) s += n;\n  return s;\n}',
    odd: 'function sumEvens(nums) {\n  let s = 0;\n  for (const n of nums) if (n % 2 !== 1) s += n;\n  return s;\n}',
    skip: 'function sumEvens(nums) {\n  let s = 0;\n  for (let i = 1; i < nums.length; i++) if (nums[i] % 2 === 0) s += nums[i];\n  return s;\n}',
    reduce: 'function sumEvens(nums) {\n  return nums.filter(n => n % 2 == 0).reduce((a, b) => a + b);\n}',
  },
  ex2: {
    ok: "function isPalindrome(s) {\n  const t = s.toLowerCase().replace(/[^a-z]/g, '');\n  return t === [...t].reverse().join('');\n}",
    raw: "function isPalindrome(s) {\n  return s === s.split('').reverse().join('');\n}",
    regex: "function isPalindrome(s) {\n  const t = s.toLowerCase().replace(/[^a-z]/, '');\n  return t === t.split('').reverse().join('');\n}",
    syntax: 'function isPalindrome(s) {\n  const t = s.toLowerCase(;\n  return t\n}',
  },
  ex3: {
    ok: 'function wordFreq(text) {\n  const m = {};\n  for (const w of text.toLowerCase().split(/\\s+/).filter(Boolean)) m[w] = (m[w] || 0) + 1;\n  return m;\n}',
    empty: "function wordFreq(text) {\n  const m = {};\n  for (const w of text.toLowerCase().split(' ')) m[w] = (m[w] || 0) + 1;\n  return m;\n}",
    caseb: "function wordFreq(text) {\n  const m = {};\n  for (const w of text.split(' ')) m[w] = (m[w] || 0) + 1;\n  return m;\n}",
  },
};

// [minute, student, 'say', text] | [minute, student, 'submit', exerciseId, variant]
const SCRIPT = [
  // ---- Group 1: productive, Cleo trips on negative numbers
  [1, 'ada', 'say', 'Hi all! Shall we start with sumEvens?'],
  [1.5, 'ben', 'say', 'yes, I can share my screen idea: loop and check n % 2'],
  [2, 'cleo', 'say', 'ok sounds good'],
  [4, 'ada', 'submit', 'ex1', 'ok'],
  [5, 'cleo', 'submit', 'ex1', 'odd'],
  [6, 'cleo', 'say', 'why does my negatives test fail?? -3 should be odd'],
  [7, 'ada', 'say', '-3 % 2 is -1 in JS, not 1. check for === 0 instead'],
  [8, 'cleo', 'say', 'ohh thanks that makes sense'],
  [9, 'cleo', 'submit', 'ex1', 'ok'],
  [9.5, 'ben', 'submit', 'ex1', 'ok'],
  [12, 'ben', 'say', 'palindrome next. lowercase and strip non letters first'],
  [15, 'ben', 'submit', 'ex2', 'ok'],
  [16, 'ada', 'submit', 'ex2', 'regex'],
  [17, 'ada', 'say', 'punctuation test fails, I used replace(/[^a-z]/)'],
  [18, 'ben', 'say', 'you need the g flag so it replaces all of them'],
  [19, 'ada', 'submit', 'ex2', 'ok'],
  [21, 'cleo', 'submit', 'ex2', 'ok'],
  [26, 'ada', 'say', 'wordFreq: split on whitespace, watch out for empty string'],
  [30, 'ada', 'submit', 'ex3', 'ok'],
  [31, 'ben', 'submit', 'ex3', 'ok'],
  [33, 'cleo', 'submit', 'ex3', 'empty'],
  [34, 'cleo', 'say', 'empty string gives {"": 1}, how do I avoid that'],
  [35, 'ben', 'say', 'filter(Boolean) after split removes empty words'],
  [37, 'cleo', 'submit', 'ex3', 'ok'],
  [38, 'cleo', 'say', 'all done! nice teamwork'],

  // ---- Group 2: off-topic chat, Fay goes quiet
  [1, 'dev', 'say', 'did anyone watch the match last night?'],
  [2, 'eli', 'say', 'yes!! that last goal was insane'],
  [2.5, 'fay', 'say', 'which exercise are we doing first?'],
  [3, 'dev', 'say', 'lol idk, the first one I guess'],
  [5, 'eli', 'say', 'anyone going to the party on friday?'],
  [8, 'dev', 'submit', 'ex1', 'reduce'],
  [9, 'dev', 'say', 'TypeError reduce of empty array with no initial value?'],
  [10, 'eli', 'say', 'no clue, google it'],
  [11, 'fay', 'say', 'maybe give reduce a 0 as start value'],
  [14, 'dev', 'submit', 'ex1', 'reduce'],
  [15, 'dev', 'say', 'still broken whatever'],
  [16, 'eli', 'say', 'brb getting food'],
  [20, 'fay', 'submit', 'ex1', 'skip'],
  [21, 'fay', 'say', 'my negatives test fails, not sure why'],
  [28, 'eli', 'say', 'back. did you guys finish?'],
  [29, 'dev', 'say', 'nope. this is boring tbh'],
  [32, 'eli', 'submit', 'ex1', 'ok'],
  [33, 'eli', 'say', 'got it, copied the for-loop from the slides'],
  [40, 'dev', 'say', 'can we just do the palindrome one'],
  [44, 'dev', 'submit', 'ex2', 'raw'],

  // ---- Group 3: stuck on palindrome, frustration
  [2, 'gus', 'say', 'hey, I already did sumEvens at home'],
  [3, 'gus', 'submit', 'ex1', 'ok'],
  [5, 'hana', 'submit', 'ex1', 'ok'],
  [6, 'ivo', 'submit', 'ex1', 'ok'],
  [8, 'hana', 'say', 'palindrome: I will try reversing the string'],
  [10, 'hana', 'submit', 'ex2', 'raw'],
  [11, 'ivo', 'submit', 'ex2', 'syntax'],
  [12, 'ivo', 'say', 'SyntaxError: Unexpected token ; what does that mean'],
  [13, 'gus', 'say', 'you have a ( without closing it'],
  [14, 'ivo', 'submit', 'ex2', 'raw'],
  [15, 'hana', 'say', 'Level fails because of the capital L'],
  [17, 'hana', 'submit', 'ex2', 'raw'],
  [18, 'hana', 'say', 'ugh I give up, nothing works'],
  [19, 'ivo', 'say', 'same, this is so frustrating'],
  [21, 'gus', 'say', 'try toLowerCase first'],
  [23, 'ivo', 'submit', 'ex2', 'regex'],
  [24, 'ivo', 'say', 'now only the panama one fails??'],
  [26, 'hana', 'say', 'how do you remove commas and spaces'],
  [28, 'gus', 'say', 'not sure, maybe ask the teacher'],
  [31, 'ivo', 'submit', 'ex2', 'regex'],
  [32, 'ivo', 'say', 'I hate regex'],
  [36, 'hana', 'submit', 'ex2', 'regex'],
  [40, 'gus', 'submit', 'ex2', 'ok'],
  [41, 'gus', 'say', 'needed the g flag on the regex!'],

  // ---- Group 4: repeated same error on wordFreq
  [1, 'jae', 'say', 'lets split the work: I do ex1, kim ex2, lu ex3?'],
  [2, 'kim', 'say', 'deal'],
  [3, 'lu', 'say', 'ok I take word frequencies'],
  [6, 'jae', 'submit', 'ex1', 'ok'],
  [9, 'kim', 'submit', 'ex2', 'ok'],
  [10, 'lu', 'submit', 'ex3', 'caseb'],
  [11, 'lu', 'say', 'case-insensitive test fails and empty string too'],
  [12, 'kim', 'say', 'use toLowerCase on the text'],
  [14, 'lu', 'submit', 'ex3', 'empty'],
  [17, 'lu', 'submit', 'ex3', 'empty'],
  [19, 'lu', 'submit', 'ex3', 'empty'],
  [20, 'lu', 'say', 'still the empty string test. I keep getting the same error'],
  [22, 'jae', 'say', 'did you filter out empty words?'],
  [23, 'lu', 'submit', 'ex3', 'empty'],
  [25, 'lu', 'say', 'yes I think so?? same error again'],
  [27, 'kim', 'say', 'can you paste your code here'],
  [28, 'lu', 'say', 'for (const w of text.toLowerCase().split(" ")) ...'],
  [29, 'kim', 'say', 'split(" ") on "" gives [""], filter it out'],
  [33, 'lu', 'submit', 'ex3', 'ok'],
  [34, 'jae', 'submit', 'ex2', 'ok'],
  [36, 'kim', 'submit', 'ex3', 'ok'],
  [40, 'jae', 'say', 'we are done, can we get a bonus exercise?'],
];

/** Expand the script into timestamped events, sorted by time. */
export function buildReplay() {
  let n = 0;
  return SCRIPT.map(([t, studentId, kind, a, b]) => {
    const groupId = STUDENTS[studentId].groupId;
    n++;
    if (kind === 'say') return { type: 'chat', id: `m${n}`, studentId, groupId, text: a, t };
    return { type: 'submission', id: `s${n}`, studentId, groupId, exerciseId: a, code: CODE[a][b], t };
  }).sort((x, y) => x.t - y.t);
}
export const CLASS_LENGTH = 50;
