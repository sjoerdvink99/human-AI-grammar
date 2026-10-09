// Feature definitions shared by tool_2 (extraction), the model, and tool_3 (explanations).

export type FeatureName =
  | 'session_minutes'
  | 'app_minutes_today'
  | 'screen_minutes_today'
  | 'app_launches_last_hour'
  | 'phone_launches_last_hour'
  | 'minutes_since_last_use'
  | 'is_late_night'
  | 'is_work_hours'
  | 'is_weekend'
  | 'at_home'
  | 'battery_level'
  | 'on_wifi'
  | 'app_is_entertainment';

export type FeatureCategory = 'intensity' | 'frequency' | 'time' | 'situation' | 'app';

export interface FeatureDef {
  name: FeatureName;
  category: FeatureCategory;
  label: string;
  /** Lower-level description of the current value (explanation_details). */
  describe: (v: number, appName: string) => string;
}

export const FEATURES: FeatureDef[] = [
  { name: 'session_minutes', category: 'intensity', label: 'Minutes in this session',
    describe: (v, a) => `You have been in ${a} for ${Math.round(v)} min this session.` },
  { name: 'app_minutes_today', category: 'intensity', label: 'Minutes on this app today',
    describe: (v, a) => `You have used ${a} for ${Math.round(v)} min today.` },
  { name: 'screen_minutes_today', category: 'intensity', label: 'Total screen time today',
    describe: (v) => `Your total screen time today is ${Math.round(v)} min.` },
  { name: 'app_launches_last_hour', category: 'frequency', label: 'Launches of this app (last hour)',
    describe: (v, a) => `You opened ${a} ${Math.round(v)} time(s) in the last hour.` },
  { name: 'phone_launches_last_hour', category: 'frequency', label: 'App launches overall (last hour)',
    describe: (v) => `You opened apps ${Math.round(v)} time(s) in the last hour.` },
  { name: 'minutes_since_last_use', category: 'frequency', label: 'Minutes since last use of this app',
    describe: (v, a) => v >= 1440 ? `You had not used ${a} for over a day.` : `You last used ${a} ${Math.round(v)} min ago.` },
  { name: 'is_late_night', category: 'time', label: 'Late night (22:00–06:00)',
    describe: (v) => v ? 'It is late at night.' : 'It is not late at night.' },
  { name: 'is_work_hours', category: 'time', label: 'Weekday working hours',
    describe: (v) => v ? 'It is during weekday working hours.' : 'It is outside weekday working hours.' },
  { name: 'is_weekend', category: 'time', label: 'Weekend',
    describe: (v) => v ? 'It is the weekend.' : 'It is a weekday.' },
  { name: 'at_home', category: 'situation', label: 'At home',
    describe: (v) => v ? 'You are at home.' : 'You are away from home.' },
  { name: 'battery_level', category: 'situation', label: 'Battery level (%)',
    describe: (v) => `Your battery is at ${Math.round(v)}%.` },
  { name: 'on_wifi', category: 'situation', label: 'On Wi-Fi',
    describe: (v) => v ? 'You are connected to Wi-Fi.' : 'You are on mobile data.' },
  { name: 'app_is_entertainment', category: 'app', label: 'Entertainment app',
    describe: (v, a) => v ? `${a} is an entertainment app (social, video or game).` : `${a} is not an entertainment app.` },
];

export const FEATURE_NAMES: FeatureName[] = FEATURES.map((f) => f.name);

export const CATEGORY_TITLES: Record<FeatureCategory, string> = {
  intensity: 'How long you have been using it',
  frequency: 'How often you have been opening it',
  time: 'Time of day',
  situation: 'Where you are and your phone state',
  app: 'The kind of app',
};

export type FeatureVector = Record<FeatureName, number>;
