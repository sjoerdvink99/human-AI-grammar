// Generates public/sample-essay.pdf: a short student essay with recurring issues
// (vague claims, "alot", comma splices, missing evidence) so feedback propagation has something to find.
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { writeFileSync, mkdirSync } from 'node:fs';

const title = 'Should Schools Ban Smartphones?';
const paragraphs = [
  'Smartphones have become a normal part of life for almost every teenager. Many schools are now debating whether students should be allowed to bring them to class. In this essay I will argue that schools should ban smartphones during lessons, but allow them during breaks.',
  'First of all, phones are very distracting. Everybody knows that students check their phones alot during class. When a notification arrives, it is hard to ignore it, the student loses focus and misses important information. Teachers spend alot of time asking students to put their phones away.',
  'Second, smartphones can make cheating easier. Students can search for answers online during a test, they can also send photos of questions to friends. This is unfair to students who study honestly. Some people say that teachers can just watch carefully, but this is not always possible in big classes.',
  'Third, social media causes stress for many young people. Studies show that it is bad for mental health. When students are on their phones during the day, they compare themselves to others and feel worse. A ban during lessons would give them a break from this pressure.',
  'On the other hand, phones can also be useful for learning. Students can use apps to practice languages or look up difficult words. Parents also want to be able to contact their children in an emergency. These are good reasons, but they do not require phones to be used during lessons.',
  'Some students argue that a ban is unfair because adults use their phones all the time. However, school is a place for learning, and the rules there are different. Everybody agrees that learning is the most important thing at school.',
  'In conclusion, smartphones have alot of benefits, but they also cause many problems in the classroom. A ban during lessons is the best solution, it keeps students focused while still allowing them to use their phones during breaks. Schools should introduce this rule as soon as possible.',
];

const doc = await PDFDocument.create();
const font = await doc.embedFont(StandardFonts.TimesRoman);
const bold = await doc.embedFont(StandardFonts.TimesRomanBold);
const W = 595, H = 842, M = 72, size = 12.5, lead = 25; // double-ish spacing leaves room for pen marks
let page = doc.addPage([W, H]);
let y = H - M;

page.drawText(title, { x: M, y, size: 18, font: bold });
y -= 40;

function wrap(text) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (font.widthOfTextAtSize(t, size) > W - 2 * M - 60) { lines.push(line); line = w; } else line = t;
  }
  if (line) lines.push(line);
  return lines;
}

for (const p of paragraphs) {
  for (const [i, line] of wrap(p).entries()) {
    if (y < M) { page = doc.addPage([W, H]); y = H - M; }
    page.drawText(line, { x: M + (i === 0 ? 20 : 0), y, size, font, color: rgb(0, 0, 0) });
    y -= lead;
  }
  y -= 8;
}

mkdirSync('public', { recursive: true });
writeFileSync('public/sample-essay.pdf', await doc.save());
console.log('wrote public/sample-essay.pdf');
