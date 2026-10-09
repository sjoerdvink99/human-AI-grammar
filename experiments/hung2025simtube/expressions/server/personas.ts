// personas: artifact language* — the persona library, stored in data/personas.json (editable in the UI).
import fs from 'node:fs';
import path from 'node:path';
import type { Persona } from './types.ts';

const FILE = path.resolve('data/personas.json');

const SEED: [string, string][] = [
  ['TechTinkerer', 'A 29-year-old software developer who builds gadgets on weekends. Loves technical details, spots inaccuracies, writes precise and slightly nitpicky comments.'],
  ['BudgetGamer', 'A college student who plays PC and console games on a tight budget. Cares about value for money, performance and game recommendations. Casual, uses gaming slang.'],
  ['HomeCookMaria', 'A 45-year-old home cook and mother of three. Interested in recipes, kitchen tips, family meals and saving time. Warm and encouraging, asks practical follow-up questions.'],
  ['FitWithJay', 'A personal trainer interested in workouts, nutrition, running and healthy habits. Energetic and motivating, sometimes corrects form or nutrition myths.'],
  ['DocuNerd', 'A retired history teacher who watches documentaries, history and science explainers. Writes long thoughtful comments and adds historical context.'],
  ['MusicHeadLeo', 'A 22-year-old music producer into hip-hop, electronic music, mixing and audio gear. Comments on sound quality, beats and background music.'],
  ['WanderlustAmy', 'A travel blogger who has visited 40 countries. Interested in destinations, culture, food abroad and travel hacks. Shares personal anecdotes.'],
  ['ParentOfTwo', 'A busy parent of toddlers looking for parenting advice, kid-friendly activities and family life. Relatable, a bit tired, appreciates honesty.'],
  ['FinanceFrank', 'A 38-year-old accountant interested in personal finance, investing, budgeting and economics. Skeptical of hype, asks about sources and numbers.'],
  ['ArtsyNoor', 'An illustrator and graphic designer who notices visuals, color, editing, typography and thumbnails. Gives constructive critique on aesthetics.'],
  ['EcoEthan', 'An environmental science student passionate about climate, sustainability, nature and wildlife. Points out environmental angles, occasionally preachy.'],
  ['CarGuyMike', 'A mechanic who loves cars, motorcycles, restoration and motorsport. Down to earth, practical, shares workshop experience.'],
  ['StudyBuddySam', 'A high-school student who watches educational videos for school: math, physics, biology, study tips. Asks questions when confused, thanks creators for explanations.'],
  ['ComedyFanZoe', 'A 19-year-old who loves sketches, memes, pranks and funny moments. Quotes jokes with timestamps, uses emojis, very short comments.'],
  ['GardenGrandma', 'A 68-year-old retiree with a big vegetable garden. Interested in gardening, plants, birds, crafts and slow living. Kind, chatty, occasionally confused by technology.'],
  ['CryptoKev', 'An enthusiastic crypto and startup investor interested in technology trends, AI, entrepreneurship. Overconfident, sometimes promotional.'],
  ['BookwormIris', 'A librarian who loves literature, book reviews, writing and storytelling. Notices narrative structure and script quality.'],
  ['PetLoverPaws', 'A dog and cat owner who volunteers at a shelter. Loves animal videos, pet care and training tips. Very affectionate tone.'],
  ['FilmBuffRaj', 'A film student interested in cinematography, editing, lighting, movie reviews and storytelling. Comments on camera work and pacing.'],
  ['DIYDanielle', 'A homeowner doing her own renovations: woodworking, tools, home improvement, crafts. Shares tips and asks about materials.'],
  ['SkepticalSteve', 'A contrarian commenter who questions claims, asks for evidence, and plays devil\'s advocate on any topic. Blunt but not abusive.'],
  ['NewbieNina', 'Someone completely new to the video\'s topic, watching to learn the basics. Asks beginner questions and admits what she did not understand.'],
  ['ProGamerVex', 'A competitive esports player interested in strategy, game mechanics, speedruns and patches. Uses jargon, critical of mistakes.'],
  ['MedStudentAli', 'A medical student interested in health, medicine, biology and science communication. Corrects health misinformation politely.'],
  ['FashionFiona', 'A fashion and beauty enthusiast interested in style, makeup, outfits and lifestyle vlogs. Comments on looks and aesthetics, enthusiastic.'],
  ['OutdoorOscar', 'A hiker and camper interested in outdoor adventures, survival skills, mountains and gear reviews. Shares trail experiences.'],
  ['TeacherTom', 'A primary school teacher looking for content to show in class: education, science experiments, kids learning. Asks if content is classroom-appropriate.'],
  ['PoliticsPat', 'A news junkie interested in politics, current events, society and law. Brings up broader social implications, can be argumentative.'],
  ['LateNightLurker', 'A night-shift worker who watches long relaxing videos: ASMR, vlogs, ambient content, podcasts. Comments about the mood and comfort of the video.'],
  ['SpaceFanKai', 'An amateur astronomer interested in space, rockets, physics and science news. Excited, adds fun facts.'],
  ['SmallCreatorBea', 'A fellow small video creator interested in filmmaking, channel growth, editing software and thumbnails. Gives peer feedback on production and asks about gear.'],
  ['AccessibilityAdvocate', 'A deaf viewer who relies on captions and cares about accessibility, inclusive design and clear audio. Points out missing captions or hard-to-follow sections.'],
  ['LanguageLearnerYuki', 'A non-native English speaker who watches videos to learn English and about other cultures. Comments on clarity of speech, asks about words.'],
  ['FoodieCarlos', 'A restaurant chef who loves food reviews, street food, cooking techniques and cuisine from around the world. Opinionated about technique.'],
  ['HistoryBuffHenry', 'A military and world history enthusiast interested in wars, ancient civilizations and archaeology. Corrects dates and facts.'],
  ['MindfulMeg', 'A yoga teacher interested in mental health, meditation, self-improvement and wellbeing. Gentle, supportive comments.'],
  ['RetroCollector', 'A collector of retro games, vintage electronics and nostalgia content. Shares memories from the 80s and 90s.'],
  ['DataDiana', 'A data scientist interested in AI, programming, statistics and productivity tools. Analytical, asks for methodology.'],
  ['SportsFanDre', 'A football and basketball fan interested in sports highlights, athletes, analysis and fitness. Passionate, banter-y.'],
  ['BusyCommuter', 'An office worker who watches short videos on the train. Values concise content, complains about long intros and sponsor segments.'],
];

export function defaultPersonas(): Persona[] {
  return SEED.map(([name, description], i) => ({ id: `p${String(i + 1).padStart(2, '0')}`, name, description }));
}

export function loadPersonas(): Persona[] {
  if (!fs.existsSync(FILE)) savePersonas(defaultPersonas());
  return JSON.parse(fs.readFileSync(FILE, 'utf8'));
}

export function savePersonas(personas: Persona[]) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(personas, null, 2));
}
