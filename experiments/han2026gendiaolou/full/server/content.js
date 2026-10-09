// Curated content: heritage_knowledge, heritage_taxonomy, historical_scenes, authenticity_rules,
// diaolou_rendering. Written for this prototype as a summary of widely known facts about the
// Kaiping Diaolou (Guangdong, China); a museum deployment would replace it with vetted texts.

/** @typedef {{id:string,title:string,sections:string[],taxonomy:string[],text:string}} KnowledgeEntry */

/** heritage_knowledge — curated texts about the heritage site */
export const heritageKnowledge = /** @type {KnowledgeEntry[]} */ ([
  {
    id: 'k-overview', title: 'What is a Diaolou?', sections: ['background'], taxonomy: [],
    text: 'Diaolou are fortified multi-storey towers built in the villages of Kaiping and neighbouring counties in the Pearl River Delta of Guangdong. Around 1,800 survive in Kaiping alone. Together with their villages they were inscribed on the UNESCO World Heritage List in 2007 as "Kaiping Diaolou and Villages".',
  },
  {
    id: 'k-emigration', title: 'Built with money from overseas', sections: ['background'], taxonomy: [],
    text: 'From the mid-19th century many men from Kaiping emigrated to North America, Southeast Asia and Australia, working on railways, in mines, laundries and shops. Their remittances, and the ideas and images they brought home, financed most towers. Building peaked in the 1920s and 1930s.',
  },
  {
    id: 'k-defence', title: 'Defence against bandits and floods', sections: ['background', 'reconstruction'], taxonomy: ['func-communal', 'func-residential', 'func-watch'],
    text: 'Families known to receive remittances were targets for bandits, and the low-lying delta often flooded. Towers gave refuge: thick walls, small barred windows with iron shutters, heavy iron doors, gun holes, and upper floors well above flood level.',
  },
  {
    id: 'k-function', title: 'Three kinds of tower by function', sections: ['background'], taxonomy: ['func-communal', 'func-residential', 'func-watch'],
    text: 'Communal towers were funded by several families and used as shared refuges in times of danger. Residential towers were built by a single wealthy family and lived in day to day. Watch towers stood at village entrances or on hills to give early warning, sometimes with searchlights and alarms.',
  },
  {
    id: 'k-villages', title: 'Villages and landscape', sections: ['background', 'reconstruction'], taxonomy: [],
    text: 'Towers rise above villages of low grey-brick houses arranged in rows facing a fish pond and a threshing ground, with rice paddies, bamboo groves, banana and lychee trees around them. Notable clusters include Zili, Majianglong, Jinjiangli and Sanmenli.',
  },
  {
    id: 'k-landmarks', title: 'Landmark towers', sections: ['background'], taxonomy: ['crown-castle', 'crown-dome'],
    text: 'Yinglong Lou in Sanmenli is often cited as the oldest surviving tower, with origins in the Ming dynasty. Ruishi Lou in Jinjiangli, completed in the 1920s with nine storeys, is the tallest, crowned by a Byzantine-style dome and Roman colonnades.',
  },
  {
    id: 'k-materials', title: 'Building materials', sections: ['reconstruction'], taxonomy: ['mat-stone', 'mat-earth', 'mat-adobe', 'mat-brick', 'mat-concrete'],
    text: 'Early towers used stone, rammed earth or adobe mud bricks. Later towers used fired green-grey bricks and, from the 1910s, reinforced concrete made with imported cement and steel bars. Concrete allowed taller towers and elaborate crowns.',
  },
  {
    id: 'k-crowns', title: 'Crowns: where East meets West', sections: ['reconstruction', 'background'], taxonomy: ['crown-gable', 'crown-swallow', 'crown-colonnade', 'crown-dome', 'crown-gothic', 'crown-castle'],
    text: 'The lower storeys are plain and defensive; the top storeys carry the decoration. Builders combined Chinese pitched roofs with Roman colonnades, Gothic arches, Islamic or Byzantine domes, Baroque gables and medieval castle battlements, copied from postcards and photographs sent home from abroad.',
  },
  {
    id: 'k-swallow', title: 'Corner turrets ("swallow nests")', sections: ['reconstruction'], taxonomy: ['crown-swallow'],
    text: 'Many towers have small projecting corner turrets at the top, nicknamed "swallow nests", with gun holes that let defenders shoot down along the walls.',
  },
  {
    id: 'k-dailylife', title: 'Daily life around 1925', sections: ['reconstruction'], taxonomy: ['func-residential'],
    text: 'In the 1920s villagers farmed rice and raised fish, women managed households while husbands worked abroad, and children attended village schools funded by emigrants. People wore loose dark cotton tunics and trousers, conical straw hats in the fields; returnees sometimes wore Western suits.',
  },
  {
    id: 'k-interior', title: 'Inside a tower', sections: ['reconstruction'], taxonomy: ['func-residential'],
    text: 'Interiors held ancestral altars, carved wooden furniture, imported clocks, gramophones and enamel basins, alongside stored rice, water jars and weapons for a siege.',
  },
  {
    id: 'k-decline', title: 'Abandonment', sections: ['futures'], taxonomy: [],
    text: 'After 1949 many owners lived overseas and the towers were left empty or locked. Without maintenance, roofs leak, wooden floors rot, plants root in the walls and concrete cracks. Many owners cannot be traced.',
  },
  {
    id: 'k-risks', title: 'Risks today', sections: ['futures'], taxonomy: ['mat-earth', 'mat-adobe', 'mat-concrete'],
    text: 'Threats include typhoons and heavy rain, flooding, humidity and termites, vegetation growing into masonry, corrosion of steel reinforcement, village depopulation, and pressure from tourism and new construction near the historic villages.',
  },
  {
    id: 'k-conservation', title: 'Conservation practice', sections: ['futures'], taxonomy: [],
    text: 'Since around 2000 local government has taken many towers into custodianship on behalf of overseas owners, repairing roofs and walls with compatible materials and documenting interiors. Good practice keeps original fabric, makes additions reversible and distinguishable, and involves descendants and villagers.',
  },
  {
    id: 'k-reuse', title: 'Living futures', sections: ['futures'], taxonomy: [],
    text: 'Some towers now serve as small museums, community halls or guesthouses. Ideas for the future include digital archives of family letters, village cultural festivals, restored paddies and ponds, and climate-adapted drainage that protects foundations from floods.',
  },
]);

/** heritage_taxonomy — the architectural categories of the buildings (a tree) */
export const heritageTaxonomy = {
  id: 'root', label: 'Diaolou', description: 'Fortified towers of Kaiping.',
  children: [
    {
      id: 'by-function', label: 'By function', description: 'What the tower was used for.',
      children: [
        { id: 'func-communal', label: 'Communal tower (众楼)', description: 'Shared refuge funded by several families; plain, massive, few windows.' },
        { id: 'func-residential', label: 'Residential tower (居楼)', description: 'Home of one wealthy family; tall, richly decorated crown.' },
        { id: 'func-watch', label: 'Watch tower (更楼)', description: 'Early-warning post at a village entrance or hill; slender.' },
      ],
    },
    {
      id: 'by-material', label: 'By material', description: 'What the walls are built of.',
      children: [
        { id: 'mat-stone', label: 'Stone', description: 'Earliest and rarest; rough-cut stone blocks.' },
        { id: 'mat-earth', label: 'Rammed earth', description: 'Compacted earth layers, often with lime; thick walls.' },
        { id: 'mat-adobe', label: 'Adobe (mud brick)', description: 'Sun-dried bricks; vulnerable to rain.' },
        { id: 'mat-brick', label: 'Fired green brick', description: 'Grey-green kiln bricks with lime mortar.' },
        { id: 'mat-concrete', label: 'Reinforced concrete', description: 'Imported cement and steel; allowed tall towers and ornate crowns.' },
      ],
    },
    {
      id: 'by-crown', label: 'By crown style', description: 'The decorated top storeys.',
      children: [
        { id: 'crown-gable', label: 'Chinese pitched roof', description: 'Traditional tiled roof with ridge ornaments.' },
        { id: 'crown-swallow', label: 'Corner turrets ("swallow nests")', description: 'Projecting corner bartizans with gun holes.' },
        { id: 'crown-colonnade', label: 'Roman colonnade', description: 'Open loggia with columns and balustrades.' },
        { id: 'crown-dome', label: 'Dome (Islamic / Byzantine)', description: 'Onion or round dome on a drum.' },
        { id: 'crown-gothic', label: 'Gothic', description: 'Pointed arches and pinnacles.' },
        { id: 'crown-castle', label: 'Castle / Baroque', description: 'Battlements, curved gables and heavy mouldings.' },
      ],
    },
  ],
};

/** The three explorable sections (values of `section`). */
export const SECTIONS = {
  background: { title: 'Background', intro: 'Who built the towers, why, and with what money.' },
  reconstruction: { title: 'Historical Reconstruction', intro: 'How the towers and their villages looked and were lived in around the 1920s.' },
  futures: { title: 'Speculative Futures', intro: 'What threatens the towers today and how they might be preserved.' },
};

/** historical_scenes — background images for each section */
export const historicalScenes = {
  background: '/assets/scene-background.svg',
  reconstruction: '/assets/scene-reconstruction.svg',
  futures: '/assets/scene-futures.svg',
};

/** diaolou_rendering — base rendering of the building used for image generation */
export const DIAOLOU_RENDERING_URL = '/assets/diaolou-base.svg';

/** Creation themes and visual presets (fields of scene_settings). */
export const THEMES = {
  reconstruction: 'Historical reconstruction (c. 1900–1940)',
  risk: 'Risk scenario (threats to the tower)',
  future: 'Speculative preservation future',
};
export const PRESETS = {
  style: ['watercolour', 'ink wash', 'archival photograph', 'painterly realism'],
  timeOfDay: ['dawn', 'midday', 'dusk', 'night'],
  weather: ['clear', 'misty', 'monsoon rain', 'typhoon'],
};

/** authenticity_rules — constraints keeping generated scenes historically plausible */
export const authenticityRules = [
  { id: 'R1', themes: ['reconstruction', 'risk', 'future'], text: 'The tower stays recognisable as a Kaiping Diaolou: a tall, narrow, multi-storey block with thick plain lower walls, small barred windows, and a decorated crown.', forbiddenTerms: ['skyscraper', 'glass curtain wall', 'pagoda', 'castle keep'] },
  { id: 'R2', themes: ['reconstruction'], text: 'Reconstructions are set between 1900 and 1940: no modern objects, vehicles, or materials.', forbiddenTerms: ['car', 'cars', 'smartphone', 'neon', 'tourist', 'tourists', 'asphalt', 'drone', 'solar panel', 'solar panels', 'satellite dish'] },
  { id: 'R3', themes: ['reconstruction', 'risk', 'future'], text: 'The landscape is the Lingnan countryside of the Pearl River Delta: rice paddies, fish ponds, bamboo, banana and lychee trees, low grey-brick village houses.', forbiddenTerms: ['snow-capped', 'desert', 'cactus', 'pine forest', 'alpine'] },
  { id: 'R4', themes: ['risk'], text: 'Risks are plausible ones: weathering, cracks, vegetation overgrowth, typhoon flooding, termites, neglect, overtourism, encroaching construction. No fantasy destruction.', forbiddenTerms: ['explosion', 'meteor', 'zombie', 'alien', 'lava', 'dragon'] },
  { id: 'R5', themes: ['future'], text: 'Preservation futures respect the original fabric: interventions are reversible and visually distinct, the tower is not demolished, replaced, or rebuilt in new materials.', forbiddenTerms: ['demolish', 'demolished', 'rebuilt in glass', 'replaced by', 'theme park'] },
  { id: 'R6', themes: ['reconstruction', 'risk', 'future'], text: 'People are depicted respectfully and in era-appropriate dress; no caricatures or exoticising stereotypes.', forbiddenTerms: ['caricature', 'exotic', 'oriental'] },
  { id: 'R7', themes: ['reconstruction', 'risk', 'future'], text: 'No text, captions, logos or watermarks in the image.', forbiddenTerms: ['logo', 'watermark', 'caption'] },
];

export function rulesForTheme(theme) {
  return authenticityRules.filter(r => r.themes.includes(theme));
}

/** Flatten the taxonomy for lookups. */
export function taxonomyIndex(node = heritageTaxonomy, out = {}) {
  out[node.id] = node;
  (node.children || []).forEach(c => taxonomyIndex(c, out));
  return out;
}
