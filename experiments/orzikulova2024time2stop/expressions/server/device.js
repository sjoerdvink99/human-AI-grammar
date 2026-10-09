// Simulated phone. A web app has no access to a real device's usage log, so this module creates
// one: the installed apps (available_apps), a 7-day history of sessions, and a live session
// driven from the phone simulator in the UI. It also creates other_users_data, a labelled
// dataset from other (synthetic) users.

export const APPS = [
  { name: 'Snapgram', category: 'social' },
  { name: 'Chirper', category: 'social' },
  { name: 'Tubeview', category: 'video' },
  { name: 'Blockfall', category: 'game' },
  { name: 'Chatter', category: 'messaging' },
  { name: 'Newsly', category: 'news' },
  { name: 'Shopper', category: 'shopping' },
  { name: 'Mailbox', category: 'productivity' },
  { name: 'Maps', category: 'navigation' },
  { name: 'Tunes', category: 'music' },
];
export const CATEGORIES = [...new Set(APPS.map((a) => a.category))];
export const LOCATIONS = ['home', 'work', 'school', 'transit', 'other'];
export const categoryOf = (app) => APPS.find((a) => a.name === app)?.category ?? 'other';

// Time is kept as integer "wall-clock minutes" (minutes since epoch, read with getUTC*),
// so hour-of-day does not depend on the server's timezone.
export const MIN_PER_DAY = 1440;
export const hourOf = (t) => new Date(t * 60000).getUTCHours();
export const dayOf = (t) => Math.floor(t / MIN_PER_DAY);
export const isWeekend = (t) => [0, 6].includes(new Date(t * 60000).getUTCDay()) ? 1 : 0;
export const fmtTime = (t) => new Date(t * 60000).toISOString().slice(0, 16).replace('T', ' ');

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());

const TYPICAL_MINUTES = { social: 9, video: 14, game: 12, messaging: 3, news: 5, shopping: 6, productivity: 4, navigation: 4, music: 10 };
const HABIT_WEIGHT = { Snapgram: 6, Chirper: 4, Tubeview: 4, Blockfall: 2, Chatter: 7, Newsly: 2, Shopper: 1, Mailbox: 3, Maps: 1, Tunes: 2 };

function locationAt(r, t) {
  const h = hourOf(t);
  if (isWeekend(t)) return r() < 0.8 ? 'home' : pick(r, ['other', 'transit']);
  if (h >= 9 && h < 17) return r() < 0.75 ? 'work' : pick(r, ['school', 'other']);
  if ((h >= 7 && h < 9) || (h >= 17 && h < 19)) return r() < 0.6 ? 'transit' : 'home';
  return 'home';
}

/** The person's device log: 7 days of past sessions ending at `now` (wall-clock minutes). */
export function generateDeviceLog(seed, now) {
  const r = rng(seed);
  const log = [];
  const weighted = APPS.flatMap((a) => Array(HABIT_WEIGHT[a.name]).fill(a.name));
  const firstDay = dayOf(now) - 7;
  let id = 0;
  for (let d = firstDay; d < dayOf(now); d++) {
    let t = d * MIN_PER_DAY + 7 * 60 + Math.floor(r() * 60);
    const end = d * MIN_PER_DAY + 24 * 60 + 30;
    let prev = null;
    while (t < end) {
      // Habitual re-checking: often reopen the same app a few minutes later.
      const app = prev && r() < 0.35 ? prev : pick(r, weighted);
      prev = app;
      const cat = categoryOf(app);
      const late = hourOf(t) >= 22 || hourOf(t) < 2 ? 1.8 : 1;
      const minutes = Math.max(1, Math.round(TYPICAL_MINUTES[cat] * late * Math.exp(0.7 * gauss(r))));
      log.push({ session_id: `s${++id}`, app, category: cat, start: t, minutes, location: locationAt(r, t) });
      t += minutes + (r() < 0.35 ? Math.round(2 + r() * 8) : Math.round(10 + r() * 50));
    }
  }
  return log;
}

// Hidden ground truth used only to give the synthetic other users plausible labels.
function trueOveruseProb(f) {
  const catW = { social: 0.9, video: 0.9, game: 0.8, shopping: 0.3, news: 0.1, messaging: -0.4, music: -0.8, productivity: -1.2, navigation: -1.5 }[f.app_category] ?? 0;
  const late = f.hour_of_day >= 23 || f.hour_of_day < 3 ? 1 : 0;
  const z = -3.2 + catW + 0.09 * f.session_minutes + 0.25 * f.launches_last_hour + 0.012 * f.app_minutes_today
    + 0.9 * late + (f.location === 'work' || f.location === 'school' ? 0.6 : 0) + 0.3 * f.is_weekend;
  return 1 / (1 + Math.exp(-z));
}

/** other_users_data: labelled feature rows contributed by 40 other users. */
export function otherUsersData(seed = 7) {
  const r = rng(seed);
  const rows = [];
  for (let u = 1; u <= 40; u++) {
    for (let k = 0; k < 15; k++) {
      const app = pick(r, APPS).name;
      const cat = categoryOf(app);
      const hour = Math.floor(r() * 24);
      const session_minutes = Math.max(1, Math.round(TYPICAL_MINUTES[cat] * Math.exp(0.8 * gauss(r))));
      const f = {
        app_category: cat,
        location: pick(r, LOCATIONS),
        hour_of_day: hour,
        is_weekend: r() < 2 / 7 ? 1 : 0,
        session_minutes,
        launches_last_hour: Math.floor(r() * 6),
        app_minutes_today: Math.round(r() * 120),
        unlocks_today: Math.round(10 + r() * 80),
      };
      rows.push({ source: `user_${u}`, ...f, label: r() < trueOveruseProb(f) ? 'overuse' : 'not_overuse' });
    }
  }
  return rows;
}
