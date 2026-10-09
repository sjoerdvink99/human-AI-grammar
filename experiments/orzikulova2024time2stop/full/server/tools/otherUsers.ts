// other_users_data: labelled usage data from other users. No real data is available, so a seeded synthetic
// dataset is generated once and stored in server/data/other_users_data.json.
import fs from 'node:fs';
import path from 'node:path';
import type { FeatureVector } from '../../shared/features.ts';
import type { LabeledRow } from '../../shared/types.ts';

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateOtherUsersData(seed = 42, users = 6, rowsPerUser = 120): LabeledRow[] {
  const rand = mulberry32(seed);
  const rows: LabeledRow[] = [];
  const base = new Date('2026-11-01T00:00:00').getTime();
  for (let u = 0; u < users; u++) {
    const lateNightBias = rand() * 1.5;
    for (let i = 0; i < rowsPerUser; i++) {
      const t = base + Math.floor(rand() * 21 * 24 * 3600_000);
      const d = new Date(t);
      const hour = d.getHours();
      const weekend = d.getDay() === 0 || d.getDay() === 6;
      const ent = rand() < 0.65 ? 1 : 0;
      const session = Math.round(rand() ** 2 * (ent ? 60 : 20));
      const appToday = session + Math.round(rand() ** 1.5 * (ent ? 150 : 40));
      const f: FeatureVector = {
        session_minutes: session,
        app_minutes_today: appToday,
        screen_minutes_today: appToday + Math.round(rand() * 200),
        app_launches_last_hour: Math.round(rand() ** 2 * 8),
        phone_launches_last_hour: Math.round(rand() * 20),
        minutes_since_last_use: Math.round(rand() ** 3 * 1440),
        is_late_night: hour >= 22 || hour < 6 ? 1 : 0,
        is_work_hours: !weekend && hour >= 9 && hour < 18 ? 1 : 0,
        is_weekend: weekend ? 1 : 0,
        at_home: rand() < (weekend || hour >= 19 || hour < 8 ? 0.85 : 0.25) ? 1 : 0,
        battery_level: Math.round(15 + rand() * 85),
        on_wifi: rand() < 0.6 ? 1 : 0,
        app_is_entertainment: ent,
      };
      const logit =
        -3.2 +
        0.035 * f.session_minutes +
        0.012 * f.app_minutes_today +
        0.004 * f.screen_minutes_today +
        0.25 * f.app_launches_last_hour -
        0.001 * f.minutes_since_last_use +
        (1 + lateNightBias) * f.is_late_night +
        0.6 * f.is_work_hours +
        1.1 * f.app_is_entertainment +
        0.3 * f.at_home +
        (rand() - 0.5) * 1.5;
      rows.push({ userId: `other_${u + 1}`, simTime: t, features: f, overuse: rand() < 1 / (1 + Math.exp(-logit)) });
    }
  }
  return rows;
}

export function loadOtherUsersData(dataDir: string): LabeledRow[] {
  const file = path.join(dataDir, 'other_users_data.json');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(generateOtherUsersData(), null, 0));
  }
  return JSON.parse(fs.readFileSync(file, 'utf8')) as LabeledRow[];
}
