// Seed dataset: automotive_feedback_1* and car_images_1* (fictional cars, hand-written reviews).
import type { CarSpec, Feedback } from '../shared/types.ts';

export interface SeedCar { id: string; name: string; spec: CarSpec; reviews: [number, string][] }

export const SEED_CARS: SeedCar[] = [
  { id: 'car01', name: 'Arrow GT', spec: { body: 'coupe', color: '#c8202a', accent: '#111', length: 1.05, roof: 0.8, wheel: 1.2, lights: 'slim', grille: 'wide', stance: 0.7 }, reviews: [
    [5, 'Looks fast even when parked. The low roof and wide stance make it feel aggressive and sporty.'],
    [4, 'Gorgeous sleek profile, a bit loud and stiff for daily commuting but thrilling on curvy roads.'],
    [4, 'The red paint and thin headlights give it a sharp, dynamic character. Not practical at all.'] ] },
  { id: 'car02', name: 'Lumen Sedan', spec: { body: 'sedan', color: '#1f2a44', accent: '#c9b37e', length: 1.1, roof: 1.0, wheel: 1.05, lights: 'slim', grille: 'wide', stance: 0.9 }, reviews: [
    [5, 'Elegant and refined. The dark blue with gold trim feels luxurious and dignified.'],
    [5, 'Quiet, comfortable, premium cabin. It looks expensive without being flashy.'],
    [4, 'Classy and mature design, maybe a bit too conservative for younger buyers.'] ] },
  { id: 'car03', name: 'Pebble', spec: { body: 'hatchback', color: '#f2b544', accent: '#fff', length: 0.82, roof: 1.05, wheel: 0.9, lights: 'round', grille: 'none', stance: 1.0 }, reviews: [
    [5, 'So cute and friendly! The round headlights look like a smiling face.'],
    [4, 'Compact, playful and cheerful. Easy to park in the city.'],
    [3, 'Adorable but feels a little cheap and toy-like inside.'] ] },
  { id: 'car04', name: 'Ridgeback', spec: { body: 'suv', color: '#5b6b3a', accent: '#222', length: 1.05, roof: 1.15, wheel: 1.25, lights: 'square', grille: 'wide', stance: 1.35 }, reviews: [
    [5, 'Rugged and tough. Feels like it can go anywhere, very adventurous.'],
    [4, 'Boxy, robust shape with a commanding high seating position. Feels safe and solid.'],
    [3, 'Powerful presence but it is bulky and the design is a bit old-fashioned.'] ] },
  { id: 'car05', name: 'Nimbus EV', spec: { body: 'hatchback', color: '#e8eef2', accent: '#28b6c8', length: 0.95, roof: 0.95, wheel: 1.1, lights: 'slim', grille: 'none', stance: 0.85 }, reviews: [
    [5, 'Futuristic and clean. The smooth white body with teal accents feels high-tech.'],
    [4, 'Minimalist, modern and calm. No grille makes it look like a gadget.'],
    [4, 'Fresh, innovative look, though some say it is a little cold and sterile.'] ] },
  { id: 'car06', name: 'Heritage 62', spec: { body: 'roadster', color: '#2f5d43', accent: '#e0d6b8', length: 0.9, roof: 1, wheel: 1.0, lights: 'round', grille: 'small', stance: 0.9 }, reviews: [
    [5, 'Nostalgic and charming. The British green and round lamps feel classic and romantic.'],
    [4, 'Open-top fun with a timeless, elegant silhouette. Pure joy on sunny days.'],
    [3, 'Beautiful retro style but cramped and not very comfortable on long trips.'] ] },
  { id: 'car07', name: 'Carrier Max', spec: { body: 'van', color: '#ffffff', accent: '#6b7c8f', length: 1.1, roof: 1.1, wheel: 0.95, lights: 'square', grille: 'small', stance: 1.0 }, reviews: [
    [4, 'Spacious and practical. Perfect family hauler, very roomy.'],
    [3, 'Functional but plain and boring to look at. A box on wheels.'],
    [4, 'Reliable and versatile, feels friendly and approachable rather than stylish.'] ] },
  { id: 'car08', name: 'Torque 4x4', spec: { body: 'pickup', color: '#2b2b2b', accent: '#e36b1e', length: 1.15, roof: 1.05, wheel: 1.3, lights: 'square', grille: 'wide', stance: 1.4 }, reviews: [
    [5, 'Muscular and intimidating. The huge wheels and black paint scream power.'],
    [4, 'Tough, masculine truck with a bold orange accent. Very confident on the road.'],
    [3, 'Aggressive look is a bit too much for me, and it feels heavy and clumsy in town.'] ] },
  { id: 'car09', name: 'Vela Wagon', spec: { body: 'wagon', color: '#8a9aa6', accent: '#334', length: 1.1, roof: 0.95, wheel: 1.05, lights: 'slim', grille: 'small', stance: 0.9 }, reviews: [
    [4, 'Sleek yet practical. A long, elegant roofline with plenty of space.'],
    [4, 'Understated and sophisticated, the silver grey looks calm and mature.'],
    [3, 'Comfortable and versatile but a little bland in person.'] ] },
  { id: 'car10', name: 'Zest', spec: { body: 'hatchback', color: '#7ac143', accent: '#1d1d1d', length: 0.85, roof: 1.0, wheel: 1.0, lights: 'square', grille: 'small', stance: 1.05 }, reviews: [
    [4, 'Bright, youthful and fun. The lime green makes me smile every morning.'],
    [4, 'Playful and energetic city car, feels light and agile.'],
    [2, 'Too loud a colour, looks cheap and a bit childish.'] ] },
  { id: 'car11', name: 'Monarch', spec: { body: 'sedan', color: '#111111', accent: '#bfbfbf', length: 1.15, roof: 1.05, wheel: 1.1, lights: 'square', grille: 'wide', stance: 1.0 }, reviews: [
    [5, 'Imposing, prestigious and powerful. The chrome grille feels like a statement of status.'],
    [4, 'Luxurious and solid, very quiet. Looks serious and authoritative.'],
    [3, 'Elegant but intimidating, some would call it arrogant.'] ] },
  { id: 'car12', name: 'Kite', spec: { body: 'roadster', color: '#1e88e5', accent: '#fff', length: 0.88, roof: 1, wheel: 1.1, lights: 'slim', grille: 'none', stance: 0.75 }, reviews: [
    [5, 'Light, nimble and exciting. Feels sporty and free with the top down.'],
    [4, 'Fresh and youthful blue, sleek and dynamic lines.'],
    [3, 'Thrilling but noisy and impractical, no space for luggage.'] ] },
  { id: 'car13', name: 'Terra Cross', spec: { body: 'suv', color: '#b5651d', accent: '#2a2a2a', length: 0.98, roof: 1.0, wheel: 1.15, lights: 'slim', grille: 'small', stance: 1.2 }, reviews: [
    [4, 'Adventurous but stylish, warm copper colour feels natural and outdoorsy.'],
    [4, 'Modern crossover with a confident, sporty stance. Feels safe and capable.'],
    [3, 'Versatile and comfortable, though the design is a bit generic.'] ] },
  { id: 'car14', name: 'Silk', spec: { body: 'coupe', color: '#d8c7e8', accent: '#7a5c99', length: 1.0, roof: 0.85, wheel: 1.0, lights: 'round', grille: 'none', stance: 0.85 }, reviews: [
    [5, 'Graceful, soft and feminine curves. Feels gentle and elegant.'],
    [4, 'Smooth, flowing shape and a calm pastel colour, very relaxing to look at.'],
    [3, 'Pretty and delicate but not very powerful.'] ] },
  { id: 'car15', name: 'Atlas Van', spec: { body: 'van', color: '#304e6e', accent: '#f2c14e', length: 1.05, roof: 1.2, wheel: 1.0, lights: 'slim', grille: 'wide', stance: 1.05 }, reviews: [
    [4, 'Roomy and modern, the slim lights make the van look surprisingly sleek.'],
    [4, 'Practical, comfortable and safe for the whole family.'],
    [3, 'Spacious but bulky and a bit dull overall.'] ] },
  { id: 'car16', name: 'Blitz R', spec: { body: 'coupe', color: '#f4d03f', accent: '#111', length: 1.0, roof: 0.75, wheel: 1.25, lights: 'slim', grille: 'wide', stance: 0.7 }, reviews: [
    [5, 'Wild, aggressive and futuristic. A race car for the street.'],
    [4, 'Bold yellow and sharp angles, extremely sporty and exciting.'],
    [2, 'Flashy and loud, uncomfortable and hard to see out of.'] ] },
];

export function seedFeedback(): Feedback[] {
  return SEED_CARS.flatMap((c) => c.reviews.map(([rating, text], i) => ({ id: `${c.id}-r${i + 1}`, carId: c.id, rating, text })));
}
