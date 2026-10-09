// Deterministic tool steps. Names follow the design: tool_1 = device sensing, tool_2 = feature
// pipeline, tool_3 = explainer, tool_4 = app controller (prompts, interventions, access, details).
import { categoryOf, hourOf, dayOf, isWeekend, fmtTime, MIN_PER_DAY, rng } from './device.js';
import { NUMERIC_FEATURES, CATEGORICAL_FEATURES, FEATURE_NAMES, columnStats } from './features.js';

/** Context counts for a moment t, from all sessions that started before t. */
function contextCounts(log, app, t) {
  const before = log.filter((s) => s.start < t);
  const today = before.filter((s) => dayOf(s.start) === dayOf(t));
  return {
    launches_last_hour: before.filter((s) => s.app === app && s.start >= t - 60).length,
    app_minutes_today: today.filter((s) => s.app === app).reduce((a, s) => a + s.minutes, 0),
    unlocks_today: today.length,
  };
}

// ---------- tool_1: device sensing ----------

/** [tool_1 extract] device log + monitored_apps -> usage_context (tabular). */
export function tool1ExtractUsageContext(deviceLog, monitoredApps) {
  return deviceLog
    .filter((s) => monitoredApps.includes(s.app))
    .map((s) => ({
      session_id: s.session_id,
      app: s.app,
      category: s.category,
      start: s.start,
      start_text: fmtTime(s.start),
      minutes: s.minutes,
      location: s.location,
      ...contextCounts(deviceLog, s.app, s.start),
    }));
}

/** [tool_1 extract] simulated phone -> current_context (record). */
export function tool1ExtractCurrentContext(sim) {
  if (!sim.open) throw new Error('No app is open on the phone');
  const { app, started } = sim.open;
  return {
    app,
    category: categoryOf(app),
    now: sim.clock,
    now_text: fmtTime(sim.clock),
    session_minutes: sim.clock - started,
    location: sim.location,
    ...contextCounts(sim.log, app, started),
  };
}

// ---------- tool_2: feature pipeline ----------

/** [tool_2 extract] a usage_context row or current_context -> feature record. */
export function tool2ExtractFeatures(ctx) {
  const t = ctx.now ?? ctx.start;
  return {
    app_category: ctx.category,
    location: ctx.location,
    hour_of_day: hourOf(t),
    is_weekend: isWeekend(t),
    session_minutes: ctx.session_minutes ?? ctx.minutes,
    launches_last_hour: ctx.launches_last_hour,
    app_minutes_today: ctx.app_minutes_today,
    unlocks_today: ctx.unlocks_today,
  };
}

/** [tool_2 compose] labelled own rows + other rows -> training_data (tabular). */
export function tool2Compose(ownLabelledRows, otherRows) {
  return [...ownLabelledRows.map((r) => ({ source: 'me', ...r })), ...otherRows];
}

// ---------- tool_3: explainer ----------

/** [tool_3 evaluate] overuse_model + current_features -> feature_importances (signed contributions to the log-odds). */
export function tool3Evaluate(model, features) {
  const out = {};
  for (const f of NUMERIC_FEATURES) {
    out[f] = model.numeric_weights[f] * (features[f] - model.scaling[f].mean) / model.scaling[f].std;
  }
  for (const c of CATEGORICAL_FEATURES) out[c] = model.categorical_weights[c][features[c]] ?? 0;
  return out;
}

/** [tool_3 translate] feature_importances -> explanations (records), strongest first. */
export function tool3Translate(importances, features, trainingData, prediction, n = 3) {
  const stats = columnStats(trainingData);
  const own = trainingData.filter((r) => r.source === 'me');
  const ownStats = own.length ? columnStats(own) : null;
  const towardLabel = prediction.label === 'overuse' ? 1 : -1;
  return Object.entries(importances)
    .filter(([, v]) => Math.sign(v) === towardLabel)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, n)
    .map(([feature, contribution]) => {
      const value = features[feature];
      const numeric = NUMERIC_FEATURES.includes(feature);
      const exp = {
        feature,
        feature_name: FEATURE_NAMES[feature],
        value,
        contribution: Number(contribution.toFixed(3)),
        direction: contribution > 0 ? 'toward_overuse' : 'away_from_overuse',
        text: explanationText(feature, value, stats),
      };
      if (numeric) {
        exp.typical = Number(stats[feature].mean.toFixed(1));
        exp.mean_when_overuse = round1(stats[feature].mean_by_label.overuse);
        exp.mean_when_not = round1(stats[feature].mean_by_label.not_overuse);
        exp.your_mean_when_overuse = ownStats ? round1(ownStats[feature].mean_by_label.overuse) : null;
        exp.your_mean_when_not = ownStats ? round1(ownStats[feature].mean_by_label.not_overuse) : null;
      } else {
        const same = trainingData.filter((r) => r[feature] === value);
        exp.overuse_rate_for_value = same.length ? Number((same.filter((r) => r.label === 'overuse').length / same.length).toFixed(2)) : null;
        const ownSame = own.filter((r) => r[feature] === value);
        exp.your_overuse_rate_for_value = ownSame.length ? Number((ownSame.filter((r) => r.label === 'overuse').length / ownSame.length).toFixed(2)) : null;
        exp.your_count_for_value = ownSame.length;
      }
      return exp;
    });
}
const round1 = (v) => (v == null ? null : Number(v.toFixed(1)));

function explanationText(feature, value, stats) {
  const typ = stats[feature] ? stats[feature].mean.toFixed(0) : null;
  switch (feature) {
    case 'session_minutes': return `You've been in this app for ${value} min straight (typical session: ${typ} min).`;
    case 'launches_last_hour': return `You opened it ${value} time(s) in the last hour (typical: ${stats[feature].mean.toFixed(1)}).`;
    case 'app_minutes_today': return `You've already spent ${value} min in it today (typical: ${typ} min).`;
    case 'unlocks_today': return `This is phone session #${value + 1} today (typical: ${typ}).`;
    case 'hour_of_day': return `It's ${String(value).padStart(2, '0')}:00, a time when use often runs long.`;
    case 'is_weekend': return value ? 'It is the weekend.' : 'It is a weekday.';
    case 'app_category': return `It is a ${value} app, a type often linked to overuse.`;
    case 'location': return `You are at ${value}.`;
    default: return `${FEATURE_NAMES[feature] ?? feature}: ${value}`;
  }
}

// ---------- tool_4: app controller ----------

/** [tool_4 execute] training_features + usage_context -> label_prompt (instruction) for a sample of sessions. */
export function tool4LabelPrompt(usageContext, count = 12, seed = 11) {
  const r = rng(seed);
  // Stratify by session length so short and long sessions both get asked about.
  const sorted = [...usageContext].sort((a, b) => a.minutes - b.minutes);
  const chosen = [];
  const step = Math.max(1, sorted.length / count);
  for (let i = 0; i < count && Math.floor(i * step) < sorted.length; i++) {
    const j = Math.min(sorted.length - 1, Math.floor(i * step + r() * step));
    chosen.push(sorted[j].session_id);
  }
  const ids = [...new Set(chosen)];
  return {
    text: 'Think back to each of these sessions. Did you use the app more, or for longer, than you meant to? Mark it as Overuse or Not overuse.',
    session_ids: ids,
  };
}

/** [tool_4 execute] overuse_prediction + explanations -> intervention (record). */
export function tool4Intervention(context, prediction, explanations) {
  return {
    app: context.app,
    kind: 'break_suggestion',
    probability: prediction.probability,
    message: `Time for a break from ${context.app}? This looks like overuse (${Math.round(prediction.probability * 100)}% likely).`,
    reasons: explanations.map((e) => e.feature),
    options: [
      { action: 'close_app', label: 'Close app (blocked for 15 min)' },
      { action: 'snooze_5', label: '5 more minutes' },
      { action: 'continue', label: 'Keep using' },
    ],
  };
}

export const BLOCK_MINUTES = 15;
export const SNOOZE_MINUTES = 5;
export const CONTINUE_QUIET_MINUTES = 20;

/** [tool_4 execute] user_response -> app_access; applies it to the simulated phone. */
export function tool4ExecuteResponse(userResponse, sim) {
  const app = sim.open?.app ?? userResponse.app;
  if (userResponse.action === 'close_app') {
    closeSession(sim);
    sim.blocked[app] = sim.clock + BLOCK_MINUTES;
    return 'blocked';
  }
  sim.quiet_until[app] = sim.clock + (userResponse.action === 'snooze_5' ? SNOOZE_MINUTES : CONTINUE_QUIET_MINUTES);
  return 'allowed';
}

export function closeSession(sim) {
  if (!sim.open) return;
  const { app, started, session_id } = sim.open;
  sim.log.push({ session_id, app, category: categoryOf(app), start: started, minutes: Math.max(1, sim.clock - started), location: sim.location, live: true });
  sim.open = null;
}

/** [tool_4 extract] explanations + detail_request -> explanation_details (text list). */
export function tool4ExplanationDetails(explanation) {
  const e = explanation;
  const lines = [e.text];
  if (e.typical !== undefined) {
    lines.push(`Across all training data, the average is ${e.typical}; ${e.mean_when_overuse ?? 'n/a'} in sessions labelled overuse and ${e.mean_when_not ?? 'n/a'} in sessions labelled not overuse.`);
    if (e.your_mean_when_overuse != null || e.your_mean_when_not != null) {
      lines.push(`In your own labels, it averaged ${e.your_mean_when_overuse ?? 'n/a'} when you said overuse and ${e.your_mean_when_not ?? 'n/a'} when you said not.`);
    } else {
      lines.push("You haven't labelled any of your own sessions with this feature yet.");
    }
  } else {
    if (e.overuse_rate_for_value != null) lines.push(`In the training data, ${Math.round(e.overuse_rate_for_value * 100)}% of sessions with "${e.value}" were labelled overuse.`);
    if (e.your_overuse_rate_for_value != null) lines.push(`You labelled ${Math.round(e.your_overuse_rate_for_value * 100)}% of your ${e.your_count_for_value} "${e.value}" sessions as overuse.`);
  }
  lines.push(`This raised the model's overuse score by ${e.contribution.toFixed(2)} (log-odds).`);
  return lines;
}

/** [tool_4 extract] usage_context -> app_usage_history: per-app, per-day summary records. */
export function tool4AppUsageHistory(usageContext) {
  const groups = new Map();
  for (const s of usageContext) {
    const day = dayOf(s.start);
    const key = `${s.app}|${day}`;
    const g = groups.get(key) ?? { id: key, app: s.app, date: fmtTime(day * MIN_PER_DAY).slice(0, 10), sessions: 0, total_minutes: 0, longest_session: 0, late_night_minutes: 0 };
    g.sessions++;
    g.total_minutes += s.minutes;
    g.longest_session = Math.max(g.longest_session, s.minutes);
    const h = hourOf(s.start);
    if (h >= 23 || h < 4) g.late_night_minutes += s.minutes;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => (a.date === b.date ? a.app.localeCompare(b.app) : b.date.localeCompare(a.date)));
}
