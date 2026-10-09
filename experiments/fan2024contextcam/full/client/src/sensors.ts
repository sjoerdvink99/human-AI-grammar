// On-device half of tool_1 (context sensing): reads the device clock and, if allowed, geolocation.
// Screen content, facial expression and music have no browser API, so they come from the Sensors panel.
import type { SensorReadings } from '../../server/contextTool.ts';

export interface SensorSettings {
  use_geolocation: boolean;
  fetch_weather: boolean;
  location_label: string;
  weather_manual: string;
  screen_content: string;
  facial_expression: string;
  music: string;
}

export const FACIAL_EXPRESSIONS = ['', 'neutral', 'happy', 'smiling', 'calm', 'tired', 'sad', 'surprised', 'stressed', 'bored'];

export const DEFAULT_SENSORS: SensorSettings = {
  use_geolocation: false,
  fetch_weather: false,
  location_label: '',
  weather_manual: '',
  screen_content: '',
  facial_expression: '',
  music: '',
};

const SAMPLES: Partial<SensorSettings>[] = [
  {
    location_label: 'a small café near the harbour',
    weather_manual: 'light rain, 11°C, late afternoon',
    screen_content: 'Reading a news article about the autumn lantern festival in the old town',
    facial_expression: 'calm',
    music: 'Lo-fi jazz piano playlist',
  },
  {
    location_label: 'city park, next to a pond',
    weather_manual: 'sunny, 24°C, breezy',
    screen_content: 'Chat with a friend planning a weekend camping trip',
    facial_expression: 'happy',
    music: '"Here Comes the Sun" (acoustic cover)',
  },
  {
    location_label: 'home office, late at night',
    weather_manual: 'clear night, 3°C, full moon',
    screen_content: 'Spreadsheet of quarterly budget figures',
    facial_expression: 'tired',
    music: 'Ambient synth soundtrack',
  },
];

export function sampleSensors(): Partial<SensorSettings> {
  return SAMPLES[Math.floor(Math.random() * SAMPLES.length)];
}

function getCoords(): Promise<{ lat: number; lon: number } | undefined> {
  if (!('geolocation' in navigator)) return Promise.resolve(undefined);
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(undefined),
      { timeout: 6000, maximumAge: 600_000 },
    ),
  );
}

export async function readSensors(s: SensorSettings): Promise<SensorReadings> {
  const now = new Date();
  return {
    local_time: `${now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, ${now.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`,
    coords: s.use_geolocation ? await getCoords() : undefined,
    location_label: s.location_label,
    weather_manual: s.weather_manual,
    fetch_weather: s.fetch_weather,
    screen_content: s.screen_content,
    facial_expression: s.facial_expression,
    music: s.music,
  };
}

/** Downscale an uploaded photo to at most `max` px on the long side, as a JPEG data URL. */
export async function loadPhoto(file: File, max = 768): Promise<{ dataUrl: string; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('could not read image'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const width = Math.round(img.width * scale);
    const height = Math.round(img.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')!.drawImage(img, 0, 0, width, height);
    return { dataUrl: canvas.toDataURL('image/jpeg', 0.85), width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}
