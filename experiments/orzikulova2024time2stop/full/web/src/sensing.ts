// tool_1 extract (client half): sense the simulated phone's context at launch and during use.
import type { ContextRecord } from '../../shared/types.ts';

export type LocationMode = 'auto' | 'home' | 'work' | 'other';

export interface PhoneSensors {
  simNow: number;
  locationMode: LocationMode;
  batteryLevel: number;
  onWifi: boolean;
}

export function resolveLocation(mode: LocationMode, simNow: number): 'home' | 'work' | 'other' {
  if (mode !== 'auto') return mode;
  const d = new Date(simNow);
  const weekday = d.getDay() !== 0 && d.getDay() !== 6;
  return weekday && d.getHours() >= 9 && d.getHours() < 18 ? 'work' : 'home';
}

export function senseContext(s: PhoneSensors, appId: string, sessionId: string, trigger: 'launch' | 'periodic'): ContextRecord {
  return {
    simTime: Math.round(s.simNow),
    appId,
    sessionId,
    location: resolveLocation(s.locationMode, s.simNow),
    batteryLevel: Math.round(s.batteryLevel),
    onWifi: s.onWifi,
    trigger,
  };
}
