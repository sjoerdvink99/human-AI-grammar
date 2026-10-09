// tool_2 extract: turn sensed context + usage log into a feature vector.
import { appById, ENTERTAINMENT } from '../../shared/apps.ts';
import type { FeatureVector } from '../../shared/features.ts';
import type { ContextRecord, UsageSession } from '../../shared/types.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;

function startOfDay(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function overlapMinutes(s: UsageSession, from: number, to: number): number {
  const a = Math.max(s.start, from);
  const b = Math.min(s.end ?? to, to);
  return Math.max(0, b - a) / MIN;
}

export function extractFeatures(ctx: ContextRecord, sessions: UsageSession[]): FeatureVector {
  const now = ctx.simTime;
  const dayStart = startOfDay(now);
  const current = sessions.find((s) => s.id === ctx.sessionId);
  const sessionStart = current?.start ?? now;
  const past = sessions.filter((s) => s.start <= now);
  const sameApp = past.filter((s) => s.appId === ctx.appId);

  const appMinutesToday = sameApp.reduce((m, s) => m + overlapMinutes(s, dayStart, now), 0);
  const screenMinutesToday = past.reduce((m, s) => m + overlapMinutes(s, dayStart, now), 0);
  const appLaunches = sameApp.filter((s) => s.start > now - HOUR).length;
  const phoneLaunches = past.filter((s) => s.start > now - HOUR).length;
  const previous = sameApp
    .filter((s) => s.id !== ctx.sessionId && s.end !== null && s.end <= sessionStart)
    .sort((a, b) => (b.end ?? 0) - (a.end ?? 0))[0];
  const sinceLast = previous ? Math.min(1440, (sessionStart - (previous.end ?? sessionStart)) / MIN) : 1440;

  const d = new Date(now);
  const hour = d.getHours();
  const dow = d.getDay();
  const weekend = dow === 0 || dow === 6;
  const app = appById(ctx.appId);

  return {
    session_minutes: round((now - sessionStart) / MIN),
    app_minutes_today: round(appMinutesToday),
    screen_minutes_today: round(screenMinutesToday),
    app_launches_last_hour: appLaunches,
    phone_launches_last_hour: phoneLaunches,
    minutes_since_last_use: round(sinceLast),
    is_late_night: hour >= 22 || hour < 6 ? 1 : 0,
    is_work_hours: !weekend && hour >= 9 && hour < 18 ? 1 : 0,
    is_weekend: weekend ? 1 : 0,
    at_home: ctx.location === 'home' ? 1 : 0,
    battery_level: Math.round(ctx.batteryLevel),
    on_wifi: ctx.onWifi ? 1 : 0,
    app_is_entertainment: app && ENTERTAINMENT.includes(app.category) ? 1 : 0,
  };
}

function round(x: number): number {
  return Math.round(x * 10) / 10;
}
