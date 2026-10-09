import type { Doc } from '../lib/types';

// Bundled sample corpus: r1 (text) with r2 (rating, price, helpful votes). Written for this prototype.
const rows: [string, number, number, number][] = [
  ['Battery lasts forever, I charge them maybe once a week and still have power left.', 5, 129, 14],
  ['The battery drains really fast, barely six hours of playback before they die.', 2, 89, 22],
  ['Charging is quick with USB-C, ten minutes of charge gives me an hour of battery.', 4, 149, 9],
  ['After three months the battery life dropped to half. Disappointed with the charging case too.', 2, 199, 31],
  ['Great battery life on long flights, the noise cancelling kept the engine hum away.', 5, 299, 40],
  ['Noise cancelling is superb, the office chatter just disappears.', 5, 349, 18],
  ['The noise cancellation creates an annoying pressure feeling in my ears.', 3, 279, 12],
  ['ANC is weak compared to my old pair, I can still hear the train noise clearly.', 2, 249, 7],
  ['Transparency mode sounds natural and the noise cancelling is strong on the subway.', 4, 329, 11],
  ['Bass is deep and punchy without muddying the vocals. Sound quality is excellent.', 5, 179, 25],
  ['The sound is tinny, no bass at all, treble is harsh at high volume.', 1, 49, 16],
  ['Warm sound signature, vocals are clear and the soundstage is wide for closed headphones.', 5, 229, 13],
  ['Too much bass for my taste, but the equalizer in the app fixes the sound.', 4, 159, 6],
  ['Crisp highs and detailed mids, the sound quality beats headphones twice the price.', 5, 119, 28],
  ['Very comfortable, I wear them all day and the ear cushions stay soft.', 5, 199, 10],
  ['They clamp my head too tight and my ears hurt after an hour.', 2, 149, 19],
  ['The headband is padded and light, comfortable even with glasses.', 4, 179, 8],
  ['Ear pads get hot and sweaty during summer, not comfortable for workouts.', 3, 99, 5],
  ['Comfortable fit, the memory foam ear cushions seal well around my ears.', 5, 249, 9],
  ['Bluetooth connection drops constantly when my phone is in my pocket.', 1, 79, 33],
  ['Pairing with my laptop and phone at the same time works flawlessly, multipoint connection is great.', 5, 219, 21],
  ['The Bluetooth range is short, the audio cuts out when I walk to the kitchen.', 2, 69, 12],
  ['Connection is stable and pairing was instant, no dropouts in months.', 5, 189, 7],
  ['Lag when watching videos, the Bluetooth latency makes lips out of sync.', 2, 59, 15],
  ['The hinge cracked after two months, cheap plastic build quality.', 1, 69, 27],
  ['Solid metal build, feels premium and survived several drops.', 5, 299, 12],
  ['The ear pads started peeling after a few months, build quality is poor for the price.', 2, 249, 24],
  ['Sturdy build quality and a hard case that protects them in my backpack.', 4, 199, 6],
  ['The microphone is terrible on calls, people say I sound far away.', 2, 179, 20],
  ['Call quality is excellent, the mic picks up my voice even in a windy street.', 5, 229, 11],
  ['Great for zoom meetings, colleagues hear me clearly through the microphone.', 4, 149, 8],
  ['The mic picks up all the background noise, unusable for calls in the office.', 2, 129, 13],
  ['Amazing value for the price, sound quality rivals premium brands.', 5, 59, 30],
  ['Overpriced for what you get, the cheaper model sounds the same.', 2, 349, 17],
  ['Worth every penny, great price during the sale and excellent battery.', 5, 99, 9],
  ['Too expensive given the plastic build and average sound.', 2, 299, 14],
  ['The app is buggy and the firmware update bricked the touch controls.', 1, 249, 26],
  ['Touch controls are intuitive, swipe for volume and tap to pause.', 4, 199, 5],
  ['I keep pausing music by accident, the touch controls are too sensitive.', 3, 179, 10],
  ['The companion app has a good equalizer and the controls are easy to customise.', 4, 229, 7],
  ['Battery is fine but the Bluetooth connection keeps dropping on my laptop.', 3, 129, 8],
  ['Comfortable and the noise cancelling is decent, though the bass is a bit boomy.', 4, 199, 6],
  ['Customer support replaced my broken pair within a week, great service.', 5, 149, 12],
  ['Support never answered my emails about the warranty for the cracked headband.', 1, 179, 19],
  ['Warranty claim was easy and support was friendly.', 4, 129, 4],
  ['Battery lasts thirty hours, charging case is compact, and the sound is balanced.', 5, 159, 10],
  ['Great sound and noise cancelling, but they are heavy and hurt my ears on long flights.', 3, 349, 15],
  ['Cheap price, cheap build, but the sound quality surprised me.', 3, 39, 11],
  ['Pairing fails half the time and the app does not find the headphones.', 1, 99, 18],
  ['Microphone and call quality are fine, battery life is the real highlight.', 4, 139, 6],
];

export const SAMPLE_DOCS: Doc[] = rows.map(([text, rating, price, helpful], i) => ({
  id: `d${i + 1}`,
  text,
  attrs: { rating, price, helpful },
}));

/** Parse an uploaded CSV: a `text` column is r1; every numeric column becomes an r2 attribute. */
export function parseCsv(csv: string): Doc[] {
  const rowsOut: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (q) {
      if (ch === '"' && csv[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') row.push(cell), (cell = '');
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csv[i + 1] === '\n') i++;
      row.push(cell), rowsOut.push(row), (row = []), (cell = '');
    } else cell += ch;
  }
  if (cell || row.length) row.push(cell), rowsOut.push(row);
  const [header, ...body] = rowsOut.filter((r) => r.some((c) => c.trim()));
  if (!header) throw new Error('Empty CSV');
  const h = header.map((x) => x.trim());
  const ti = h.findIndex((x) => x.toLowerCase() === 'text');
  if (ti < 0) throw new Error('CSV needs a "text" column');
  const numeric = h
    .map((name, j) => ({ name, j }))
    .filter(({ j }) => j !== ti && body.every((r) => r[j] === undefined || r[j].trim() === '' || !isNaN(Number(r[j]))));
  return body.map((r, i) => ({
    id: `d${i + 1}`,
    text: r[ti] ?? '',
    attrs: Object.fromEntries(numeric.map(({ name, j }) => [name, Number(r[j] || 0)])),
  }));
}
