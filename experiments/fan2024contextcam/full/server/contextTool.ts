// tool_1 extract — context sensing and retrieval APIs (deterministic, no model).
// Combines on-device sensor readings sent by the client with server-side retrieval (Open-Meteo weather).
import type { ContextRecord } from '../shared/types.ts';

export interface SensorReadings {
  local_time?: string; // ISO-like local time string from the device
  coords?: { lat: number; lon: number };
  location_label?: string;
  screen_content?: string;
  facial_expression?: string;
  music?: string;
  weather_manual?: string;
  fetch_weather?: boolean;
}

const WMO: Record<number, string> = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'fog', 48: 'rime fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'dense drizzle', 61: 'light rain', 63: 'rain', 65: 'heavy rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 80: 'rain showers', 81: 'rain showers', 82: 'violent rain showers',
  95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with hail',
};

async function retrieveWeather(lat: number, lon: number): Promise<string | undefined> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=temperature_2m,weather_code,is_day`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return undefined;
    const j = (await res.json()) as { current?: { temperature_2m: number; weather_code: number; is_day: number } };
    if (!j.current) return undefined;
    const c = j.current;
    return `${WMO[c.weather_code] ?? `code ${c.weather_code}`}, ${Math.round(c.temperature_2m)}°C, ${c.is_day ? 'daytime' : 'night'}`;
  } catch {
    return undefined;
  }
}

function clean(s?: string, max = 600) {
  const t = (s ?? '').trim();
  return t ? t.slice(0, max) : undefined;
}

export async function extractContext(r: SensorReadings): Promise<ContextRecord> {
  const ctx: ContextRecord = {};
  ctx.time = clean(r.local_time) ?? new Date().toString();
  const loc = clean(r.location_label);
  if (loc) ctx.location = loc;
  else if (r.coords) ctx.location = `lat ${r.coords.lat.toFixed(2)}, lon ${r.coords.lon.toFixed(2)}`;
  let weather = clean(r.weather_manual);
  if (!weather && r.fetch_weather && r.coords) weather = await retrieveWeather(r.coords.lat, r.coords.lon);
  if (weather) ctx.weather = weather;
  const screen = clean(r.screen_content, 1500);
  if (screen) ctx.screen_content = screen;
  const face = clean(r.facial_expression);
  if (face) ctx.facial_expression = face;
  const music = clean(r.music);
  if (music) ctx.music = music;
  return ctx;
}
