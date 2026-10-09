// tool_3: feature attribution (evaluate) and readable explanations (translate).
import { appById } from '../../shared/apps.ts';
import {
  CATEGORY_TITLES,
  FEATURES,
  type FeatureCategory,
  type FeatureName,
  type FeatureVector,
} from '../../shared/features.ts';
import type { Explanation, OveruseModel } from '../../shared/types.ts';

/**
 * tool_3 evaluate → feature_importances.
 * For the logistic model this is the exact additive attribution of the logit relative to the training mean
 * (equivalent to linear SHAP): contribution_i = w_i * (x_i - mean_i) / std_i.
 */
export function featureImportances(model: OveruseModel, x: FeatureVector): Record<FeatureName, number> {
  const out = {} as Record<FeatureName, number>;
  for (const f of FEATURES) {
    const z = (x[f.name] - model.means[f.name]) / (model.stds[f.name] || 1);
    out[f.name] = Math.round(model.weights[f.name] * z * 1000) / 1000;
  }
  return out;
}

/** One-line reason per category, phrased from the strongest feature in that category. */
function reasonText(top: FeatureName, x: FeatureVector, appName: string): string {
  const v = x[top];
  switch (top) {
    case 'session_minutes': return `You've been in ${appName} for ${Math.round(v)} min straight.`;
    case 'app_minutes_today': return `You've spent ${Math.round(v)} min on ${appName} today.`;
    case 'screen_minutes_today': return `Your screen time today is already ${Math.round(v)} min.`;
    case 'app_launches_last_hour': return `You've opened ${appName} ${Math.round(v)} times in the last hour.`;
    case 'phone_launches_last_hour': return `You've been switching between apps a lot (${Math.round(v)} launches this hour).`;
    case 'minutes_since_last_use': return v < 1440 ? `You came back to ${appName} only ${Math.round(v)} min after last using it.` : `It's been a while since you used ${appName}.`;
    case 'is_late_night': return v ? `It's late at night — a time you tend to overuse.` : `This time of day is linked to overuse for you.`;
    case 'is_work_hours': return v ? `It's during working hours.` : `It's your free time, when overuse is more likely.`;
    case 'is_weekend': return v ? `It's the weekend.` : `It's a weekday.`;
    case 'at_home': return v ? `You're at home, where overuse is more likely.` : `You're out, where overuse is more likely for you.`;
    case 'battery_level': return `Your battery is at ${Math.round(v)}%.`;
    case 'on_wifi': return v ? `You're on Wi-Fi.` : `You're on mobile data.`;
    case 'app_is_entertainment': return v ? `${appName} is an entertainment app.` : `${appName} is often overused.`;
  }
}

/** tool_3 translate → explanations: categories with the largest positive contribution to "overuse". */
export function buildExplanations(
  importances: Record<FeatureName, number>,
  x: FeatureVector,
  appId: string,
  maxItems = 3,
): Explanation[] {
  const appName = appById(appId)?.name ?? appId;
  const byCat = new Map<FeatureCategory, FeatureName[]>();
  for (const f of FEATURES) byCat.set(f.category, [...(byCat.get(f.category) ?? []), f.name]);

  const items: Explanation[] = [];
  for (const [category, names] of byCat) {
    const contribution = names.reduce((s, n) => s + importances[n], 0);
    if (contribution <= 0.05) continue;
    const sorted = [...names].sort((a, b) => importances[b] - importances[a]);
    const top = sorted[0];
    items.push({
      category,
      title: CATEGORY_TITLES[category],
      text: reasonText(top, x, appName),
      contribution: Math.round(contribution * 100) / 100,
      // explanation_details: lower-level descriptions of each feature in the category.
      details: sorted.map((n) => {
        const def = FEATURES.find((f) => f.name === n)!;
        const dir = importances[n] > 0.05 ? 'raises' : importances[n] < -0.05 ? 'lowers' : 'barely affects';
        return `${def.describe(x[n], appName)} This ${dir} the overuse estimate (${fmt(importances[n])}).`;
      }),
    });
  }
  return items.sort((a, b) => b.contribution - a.contribution).slice(0, maxItems);
}

function fmt(v: number): string {
  return (v >= 0 ? '+' : '') + v.toFixed(2);
}
