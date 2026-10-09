import type { AuthenticityRule, SceneSettings } from './types';

/** authenticity_rules_1 — constraints that keep imagined scenes faithful to the heritage. */
export const authenticityRules: AuthenticityRule[] = [
  {
    id: 'R1',
    aspect: 'Form',
    rule: 'The diaolou keeps its proportions: a tall, plain, mostly windowless lower shaft with an ornate crown (loggia, balustrade, corner turrets, rooftop pavilion). Do not add or remove storeys.',
    forbiddenTerms: ['extra storeys', 'extra floors', 'skyscraper', 'shorter tower'],
  },
  {
    id: 'R2',
    aspect: 'Type',
    rule: 'The tower is a Kaiping diaolou, never a pagoda, European castle, lighthouse, minaret or temple.',
    forbiddenTerms: ['pagoda', 'castle', 'lighthouse', 'minaret', 'temple'],
  },
  {
    id: 'R3',
    aspect: 'Openings',
    rule: 'Windows stay small with steel shutters; no large glass windows, glass curtain walls or balconies on the shaft.',
    forbiddenTerms: ['glass facade', 'curtain wall', 'large windows', 'neon'],
  },
  {
    id: 'R4',
    aspect: 'Setting',
    rule: 'The landscape is the Pearl River Delta countryside of Guangdong: paddy fields, fish ponds, bamboo, low grey-brick village houses, subtropical vegetation. No snow-capped mountains, deserts or oceans beside the tower.',
    forbiddenTerms: ['desert', 'snow-capped', 'snowy mountains', 'ocean', 'beach', 'palm beach'],
  },
  {
    id: 'R5',
    aspect: 'Respect',
    rule: 'Depict the tower as a heritage building: no destruction, graffiti, fantasy creatures attacking it, or commercial advertising on it.',
    forbiddenTerms: ['graffiti', 'dragon attacking', 'explosion', 'billboard', 'advertisement', 'ruined by'],
  },
  {
    id: 'R6',
    aspect: 'History',
    rule: 'People, clothing and objects match the chosen era; avoid anachronisms such as cars or smartphones in the 1920s.',
    forbiddenTerms: [],
  },
];

/** Options for scene_settings_1; the human selects one value per field. */
export const sceneSettingOptions: Record<keyof SceneSettings, string[]> = {
  era: ['Late Qing (1900s)', 'Republican boom (1920s)', 'Wartime (1940s)', 'Present day'],
  season: ['Spring', 'Summer', 'Autumn', 'Winter'],
  timeOfDay: ['Dawn', 'Midday', 'Sunset', 'Night'],
  weather: ['Clear', 'Misty', 'Rain', 'Typhoon clouds'],
  style: ['Watercolour', 'Ink wash', 'Flat poster', 'Woodcut'],
  viewpoint: ['From the paddy fields', 'From across the pond', 'Village lane', 'Distant panorama'],
};

export const defaultSettings: SceneSettings = {
  era: 'Republican boom (1920s)',
  season: 'Summer',
  timeOfDay: 'Sunset',
  weather: 'Clear',
  style: 'Watercolour',
  viewpoint: 'From the paddy fields',
};

/** Code-side enforcement: which forbidden terms appear in a prompt. */
export function findViolations(prompt: string, rules: AuthenticityRule[] = authenticityRules): string[] {
  const p = prompt.toLowerCase();
  const out: string[] = [];
  for (const r of rules) for (const t of r.forbiddenTerms) {
    const re = new RegExp(`(^|[^a-z])${t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?([^a-z]|$)`);
    if (re.test(p)) out.push(`${r.id}: ${t}`);
  }
  return out;
}
