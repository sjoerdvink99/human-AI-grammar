// Generates samples/reviews.csv: deterministic, fictional reviews for a to-do app "TaskFlow".
import fs from 'node:fs';

const themes: { w: number[]; rating: [number, number]; texts: string[] }[] = [
  { w: [2, 3, 6, 8, 4, 2], rating: [1, 2], texts: [
    'App crashes every time I try to attach a photo to a task.',
    'Since the last update it crashes on launch. I have reinstalled twice.',
    'Keeps crashing when I open the calendar view. Lost my work twice.',
    'Constant crashes on my iPhone after the update. Please fix.' ] },
  { w: [5, 5, 4, 3, 3, 2], rating: [1, 3], texts: [
    'Sync between my phone and laptop is unreliable. Tasks disappear and come back hours later.',
    'My tasks did not sync to the iPad. Very frustrating when working on the go.',
    'Duplicated tasks everywhere after syncing with the web version.',
    'Changes made offline are lost when I reconnect.' ] },
  { w: [1, 2, 3, 6, 9, 10], rating: [1, 2], texts: [
    'The new subscription price is way too high for a to-do list.',
    'They moved basic features behind the paywall. Not paying monthly for reminders.',
    'Pricing went up 40% with no new features. Cancelled my subscription.',
    'Too expensive now. The free tier is useless.' ] },
  { w: [4, 4, 4, 4, 4, 4], rating: [4, 5], texts: [
    'Love the clean design. It keeps my day organized.',
    'Best task manager I have used, the widgets are great.',
    'Simple and fast. The natural language due dates are brilliant.',
    'Great app, the recurring tasks feature saves me time every week.' ] },
  { w: [3, 3, 3, 2, 2, 2], rating: [2, 3], texts: [
    'Reminders arrive late or not at all. I missed a meeting because of it.',
    'Notifications stopped working after I changed my time zone.',
    'I get the same reminder three times. Annoying.',
    'Push notifications are unreliable on Android.' ] },
  { w: [2, 2, 2, 3, 3, 3], rating: [2, 4], texts: [
    'Please add a dark mode, the white screen hurts at night.',
    'Would be great to share lists with my family. Missing collaboration.',
    'Needs an export to CSV. I cannot get my data out.',
    'I wish I could set priorities with colors.' ] },
  { w: [1, 1, 2, 3, 2, 2], rating: [1, 2], texts: [
    'Cannot log in with my Google account anymore. It just spins.',
    'Login keeps failing with an unknown error. Support never replied.',
    'I was logged out and the password reset email never arrived.',
    'Sign in with Apple is broken since last week.' ] },
];

let seed = 42;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const rows = [['id', 'date', 'rating', 'title', 'text']];
const months = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];
let id = 1;
months.forEach((m, mi) => {
  themes.forEach((t) => {
    for (let i = 0; i < t.w[mi]; i++) {
      const text = t.texts[Math.floor(rnd() * t.texts.length)];
      const extra = rnd() < 0.25 ? ' ' + themes[3].texts[Math.floor(rnd() * 4)].replace('Love', 'Otherwise I like').replace('Best', 'Still the best') : '';
      const day = String(1 + Math.floor(rnd() * 28)).padStart(2, '0');
      const rating = t.rating[0] + Math.floor(rnd() * (t.rating[1] - t.rating[0] + 1));
      const title = '';
      rows.push([`r${id++}`, `${m}-${day}T10:00:00Z`, String(rating), title, text + extra]);
    }
  });
});
const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
fs.writeFileSync('samples/reviews.csv', rows.map((r) => r.map(esc).join(',')).join('\n') + '\n');
console.log(`wrote ${rows.length - 1} reviews`);
