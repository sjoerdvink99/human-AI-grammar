// Classroom simulator: the data source standing in for a real class. It produces code_submissions and
// chat_messages from simulated students with different working and collaboration styles.
import { EXERCISES } from './exercises.js';
import { MIN, uid } from './state.js';

const PERSONAS = {
  strong: { submitRate: 0.35, advance: 0.75, chatRate: 0.35, w: { 'help request': 0.5, explanation: 3, 'debugging discussion': 1.5, 'task coordination': 1, acknowledgement: 1, 'off-topic': 0.3 } },
  average: { submitRate: 0.3, advance: 0.5, chatRate: 0.4, w: { 'help request': 1.5, explanation: 1, 'debugging discussion': 2, 'task coordination': 1, acknowledgement: 1.5, 'off-topic': 0.5 } },
  struggling: { submitRate: 0.35, advance: 0.2, chatRate: 0.45, w: { 'help request': 4, explanation: 0.2, 'debugging discussion': 1.5, 'task coordination': 0.3, acknowledgement: 1, 'off-topic': 0.5 } },
  offtopic: { submitRate: 0.15, advance: 0.45, chatRate: 0.7, w: { 'help request': 0.5, explanation: 0.3, 'debugging discussion': 0.5, 'task coordination': 0.3, acknowledgement: 1, 'off-topic': 5 } },
  silent: { submitRate: 0.12, advance: 0.3, chatRate: 0.02, w: { 'help request': 1, explanation: 0, 'debugging discussion': 0, 'task coordination': 0, acknowledgement: 1, 'off-topic': 0 } },
  coordinator: { submitRate: 0.28, advance: 0.55, chatRate: 0.5, w: { 'help request': 0.5, explanation: 1, 'debugging discussion': 1, 'task coordination': 4, acknowledgement: 1.5, 'off-topic': 0.2 } },
  solo: { submitRate: 0.45, advance: 0.8, chatRate: 0.03, w: { 'help request': 0, explanation: 0.5, 'debugging discussion': 0, 'task coordination': 0, acknowledgement: 1, 'off-topic': 0 } },
};

const GROUPS = [
  { name: 'Group A', members: [['Ava', 'strong'], ['Ben', 'strong'], ['Cleo', 'average']] },
  { name: 'Group B', members: [['Dev', 'struggling'], ['Ema', 'struggling'], ['Finn', 'average']] },
  { name: 'Group C', members: [['Gus', 'average'], ['Hana', 'offtopic'], ['Ivo', 'offtopic']] },
  { name: 'Group D', members: [['Jae', 'strong'], ['Kai', 'average'], ['Lena', 'silent']] },
  { name: 'Group E', members: [['Milo', 'coordinator'], ['Nia', 'coordinator'], ['Omar', 'average']] },
  { name: 'Group F', members: [['Pia', 'solo'], ['Quin', 'struggling'], ['Rosa', 'average']] },
];

const EX_TALK = {
  ex1: { help: ['my sumEvens gives NaN, why?', 'how do I check if a number is even?', 'stuck on sumEvens, the negative test fails'], explain: ['use x % 2 === 0 for evens, it works for negatives too', 'start the sum at 0 or you get NaN', 'loop from index 0, not 1'], debug: ['the loop starts at 1 so the first element is skipped', 'I get undefined because s is never initialised', 'negative evens: -2 % 2 is -0 so === 0 still works'] },
  ex2: { help: ['isPalindrome fails on the Panama test, any idea?', 'strings dont have reverse()?', 'how do I ignore punctuation?'], explain: ['split("").reverse().join("") reverses a string', 'lowercase it first then strip non letters with a regex', 'replace(/[^a-z0-9]/g, "") removes the punctuation'], debug: ['TypeError: s.reverse is not a function', 'RaceCar fails because of the capital letters', 'my regex removes the digits too'] },
  ex3: { help: ['fizzBuzz prints Fizz at 15 instead of FizzBuzz', 'why does my array start with 0?', 'confused about the order of the if checks'], explain: ['check 15 first, otherwise 3 catches it', 'loop i from 1 to n inclusive', 'push String(i) not the number'], debug: ['the fizzbuzz at 15 test still fails', 'off by one, my loop starts at 0', 'expected "1" but got 1, need strings'] },
  ex4: { help: ['flatten gives maximum call stack exceeded', 'how does recursion work for nested arrays?', 'my flatten only goes one level deep'], explain: ['call flatten on the inner array and spread the result', 'base case: if it is not an array push the value', 'use r.push(...flatten(x)) for nested arrays'], debug: ['RangeError: Maximum call stack size exceeded', 'deep nesting test fails, I only spread once', 'I push the array instead of its elements'] },
};
const COORD = ['lets each try sumEvens then compare', 'I will do the palindrome one, who takes fizzbuzz?', 'can we share our solutions when done?', 'lets go through the failing tests together', 'should we move on to the next exercise?', 'who wants to explain recursion to the group?'];
const ACK = ['ok thanks!', 'got it', 'nice, that worked', 'makes sense', 'yes', 'ah I see'];
const OFF = ['did anyone watch the game last night?', 'what are you doing this weekend?', 'I am so hungry', 'lol', 'this room is freezing', 'anyone going to the concert friday?', 'haha same'];

const pick = (rand, arr) => arr[Math.floor(rand() * arr.length)];
function weighted(rand, w) {
  const entries = Object.entries(w);
  const total = entries.reduce((s, [, v]) => s + v, 0);
  let r = rand() * total;
  for (const [k, v] of entries) { if ((r -= v) <= 0) return k; }
  return entries[0][0];
}

export function createSimulator(seed = 42) {
  let s = seed >>> 0;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const sim = new Map(); // studentId -> {exIdx, variantIdx, persona}

  function setup(state) {
    GROUPS.forEach((g, gi) => {
      const gid = `g${gi + 1}`;
      const members = g.members.map(([name, persona], mi) => {
        const id = `s${gi + 1}${mi + 1}`;
        state.students.push({ id, name, groupId: gid, simulated: true, persona });
        sim.set(id, { exIdx: 0, variantIdx: persona === 'strong' || persona === 'solo' ? 1 : 0, persona });
        return id;
      });
      state.groups.push({ id: gid, name: g.name, members });
    });
  }

  function talk(state, st, studentId) {
    const p = PERSONAS[st.persona];
    const cat = weighted(rand, p.w);
    const ex = EXERCISES[Math.min(st.exIdx, EXERCISES.length - 1)];
    const t = EX_TALK[ex.id];
    if (cat === 'help request') return pick(rand, t.help);
    if (cat === 'explanation') return pick(rand, t.explain);
    if (cat === 'debugging discussion') return pick(rand, t.debug);
    if (cat === 'task coordination') return pick(rand, COORD);
    if (cat === 'acknowledgement') return pick(rand, ACK);
    return pick(rand, OFF);
  }

  /** Advance the simulation by dt session-ms; returns new submissions and messages. */
  function tick(state, dt, t) {
    const submissions = [];
    const messages = [];
    const minutes = dt / MIN;
    for (const stu of state.students) {
      const st = sim.get(stu.id);
      if (!st || !stu.simulated) continue;
      const p = PERSONAS[st.persona];
      if (st.exIdx < EXERCISES.length && rand() < p.submitRate * minutes) {
        const ex = EXERCISES[st.exIdx];
        const variant = ex.variants[Math.min(st.variantIdx, ex.variants.length - 1)];
        submissions.push({ id: uid('sub'), studentId: stu.id, groupId: stu.groupId, exerciseId: ex.id, code: `// ${stu.name}, attempt\n${variant}`, time: t });
        if (st.variantIdx >= ex.variants.length - 1) { st.exIdx++; st.variantIdx = st.persona === 'strong' || st.persona === 'solo' ? 1 : 0; }
        else if (rand() < p.advance) st.variantIdx++;
      }
      if (rand() < p.chatRate * minutes) {
        messages.push({ id: uid('m'), groupId: stu.groupId, studentId: stu.id, text: talk(state, st, stu.id), time: t });
      }
    }
    return { submissions, messages };
  }

  return { setup, tick };
}
