// Generates examples/*.json: the example chains of processes 6–11.
// Run: node scripts/build-examples.mjs
import { writeFile, mkdir } from 'node:fs/promises';
import { handlesOf } from '../public/shared/chain.mjs';
import { JS_PRESETS } from '../public/shared/presets.mjs';

function builder(id, name, description) {
  const nodes = [];
  const edges = [];
  const add = (nid, type, col, row, extra = {}) => {
    const n = { id: nid, type, title: nid, x: 40 + col * 250, y: 40 + row * 150, breakpoint: false, ...extra };
    if (type === 'js' && extra.preset) {
      const p = JS_PRESETS[extra.preset];
      n.inputs = extra.inputs || p.inputs;
      n.code = extra.code || p.code;
    }
    if (type === 'llm') Object.assign(n, { categories: [], samples: 1, map: true, ...extra });
    n.inputs = handlesOf(n);
    nodes.push(n);
    return nid;
  };
  const link = (from, to, toHandle) => {
    const handle = toHandle || nodes.find((n) => n.id === to).inputs[0];
    edges.push({ id: `e_${from}_${to}_${handle}`, from, to, toHandle: handle });
  };
  return { add, link, done: (plan) => ({ id, name, description, plan, nodes, edges }) };
}

// Processes 6, 7, 8: music chatbot (one chain, three branches)
function musicChatbot() {
  const b = builder('music_chatbot', 'Music chatbot', 'Processes 6–8: answers music questions, searches for music through an external API, or chats with a toxicity filter.');
  const { add, link } = b;
  add('message', 'input', 0, 2, { title: 'User message' });
  add('music_relevance', 'llm', 1, 2, { title: 'Is it about music? (model_1 assign)', prompt: 'Is the following chat message about music (songs, artists, albums, playing music)?\n\nMessage: {{message}}', categories: ['music', 'not_music'] });
  add('gate_music', 'filter', 2, 1, { title: 'Music messages', allowed: ['music'] });
  add('gate_chat', 'filter', 2, 4, { title: 'Other messages', allowed: ['not_music'] });
  add('music_intent', 'llm', 3, 1, { title: 'Music intent (model_1 assign)', prompt: 'Classify the intent of this music-related message. "artist_facts" = asking for facts or lists of artists/songs; "play_music" = asking to play or find a specific song or artist.\n\nMessage: {{message}}', categories: ['artist_facts', 'play_music'] });
  add('gate_facts', 'filter', 4, 0, { title: 'Factual question', allowed: ['artist_facts'] });
  add('gate_play', 'filter', 4, 2, { title: 'Play request', allowed: ['play_music'] });
  // process 6
  add('artist_list', 'llm', 5, 0, { title: 'Answer as numbered list (model_1 generate)', prompt: 'Answer the music question with a numbered list of at most 5 artists, one per line, names only.\n\nQuestion: {{question}}' });
  add('artists', 'js', 6, 0, { title: 'Split artists (tool_2)', preset: 'split_list' });
  // process 7
  add('entities_text', 'llm', 5, 2, { title: 'Extract artists/songs (model_1 extract)', prompt: 'Extract the artist names and song titles mentioned in this request. Output them comma-separated, nothing else.\n\nRequest: {{request}}' });
  add('artists_or_songs', 'js', 6, 2, { title: 'Split names (tool_2)', preset: 'split_list' });
  add('youtube_query', 'js', 7, 2, { title: 'Format query (tool_2)', preset: 'format_query' });
  add('youtube_matches', 'api', 8, 2, { title: 'Music search API (tool_3)' });
  add('search_reply', 'js', 9, 2, { title: 'Compose reply (tool_2)', preset: 'format_reply' });
  // process 8
  add('draft_reply', 'llm', 3, 4, { title: 'Chat reply (model_1 generate)', prompt: 'You are a friendly music chatbot. Reply briefly and conversationally to this message. If appropriate, steer gently back to music.\n\nMessage: {{message}}' });
  add('toxicity_label', 'toxicity', 4, 4, { title: 'Toxicity (model_2 assign)' });
  add('allowed_reply', 'filter', 5, 4, { title: 'Only non-toxic (tool_1 select)', allowed: ['non_toxic'] });
  add('reply', 'output', 10, 2, { title: 'Bot reply' });

  link('message', 'music_relevance', 'message');
  link('message', 'gate_music', 'value'); link('music_relevance', 'gate_music', 'label');
  link('message', 'gate_chat', 'value'); link('music_relevance', 'gate_chat', 'label');
  link('gate_music', 'music_intent', 'message');
  link('gate_music', 'gate_facts', 'value'); link('music_intent', 'gate_facts', 'label');
  link('gate_music', 'gate_play', 'value'); link('music_intent', 'gate_play', 'label');
  link('gate_facts', 'artist_list', 'question');
  link('artist_list', 'artists', 'text');
  link('gate_play', 'entities_text', 'request');
  link('entities_text', 'artists_or_songs', 'text');
  link('artists_or_songs', 'youtube_query', 'names');
  link('youtube_query', 'youtube_matches', 'query');
  link('youtube_matches', 'search_reply', 'matches');
  link('gate_chat', 'draft_reply', 'message');
  link('draft_reply', 'toxicity_label', 'text');
  link('draft_reply', 'allowed_reply', 'value'); link('toxicity_label', 'allowed_reply', 'label');
  link('artists', 'reply', 'value');
  link('search_reply', 'reply', 'value');
  link('allowed_reply', 'reply', 'value');
  return b.done({ goal: 'A chatbot that answers music questions, plays music, and chats safely otherwise.', subtasks: ['Decide whether the message is about music', 'Find the music intent', 'Answer factual questions as a list', 'Search for requested songs', 'Chat about other topics and filter toxic replies'] });
}

// Process 9
function adGenerator() {
  const b = builder('ad_generator', 'Advertisement generator', 'Process 9: classify review attributes, then route to a specialised description prompt.');
  const { add, link } = b;
  add('review_attributes', 'input', 0, 1, { title: 'Review attributes' });
  add('review_class', 'llm', 1, 1, { title: 'Product class (model_1 assign)', prompt: 'These attributes come from customer reviews of a product. Classify the product: "discount" (cheap, good value), "high_end" (premium, luxury) or "generic" (neither).\n\nAttributes: {{attributes}}', categories: ['discount', 'high_end', 'generic'] });
  ['discount', 'high_end', 'generic'].forEach((c, i) => add(`gate_${c}`, 'filter', 2, i, { title: `If ${c}`, allowed: [c] }));
  add('ad_discount', 'llm', 3, 0, { title: 'Bargain ad (model_1 generate)', prompt: 'Write a punchy two-sentence editorial ad for a budget product that stresses value for money, using these review attributes: {{attributes}}' });
  add('ad_high_end', 'llm', 3, 1, { title: 'Luxury ad (model_1 generate)', prompt: 'Write an elegant two-sentence editorial description for a premium product, evoking craftsmanship and exclusivity, using these review attributes: {{attributes}}' });
  add('ad_generic', 'llm', 3, 2, { title: 'Everyday ad (model_1 generate)', prompt: 'Write a friendly two-sentence editorial description for an everyday product, using these review attributes: {{attributes}}' });
  add('advertisement', 'output', 4, 1, { title: 'Advertisement' });
  link('review_attributes', 'review_class', 'attributes');
  for (const c of ['discount', 'high_end', 'generic']) {
    link('review_attributes', `gate_${c}`, 'value'); link('review_class', `gate_${c}`, 'label');
    link(`gate_${c}`, `ad_${c}`, 'attributes');
    link(`ad_${c}`, 'advertisement', 'value');
  }
  return b.done({ goal: 'Generate an advert whose tone fits the kind of product.', subtasks: ['Classify the product from review attributes', 'Write a description in the fitting style'] });
}

// Process 10
function vacationPhotos() {
  const b = builder('vacation_photos', 'Imaginary vacation photos', 'Process 10: activities → summer filter → destinations → photo descriptions.');
  const { add, link } = b;
  add('vacation_theme', 'input', 0, 1, { title: 'Vacation theme' });
  add('activities_text', 'llm', 1, 0, { title: 'Propose activities (model_1 generate)', prompt: 'List 6 vacation activities for the theme "{{theme}}". Mix seasons. Numbered list, short names only.' });
  add('activities', 'js', 2, 0, { title: 'Split activities (tool_2)', preset: 'split_list' });
  add('activity_labels', 'llm', 3, 0, { title: 'Summer? (model_1 assign)', prompt: 'Is the vacation activity "{{activity}}" typically done in summer?', categories: ['summer', 'not_summer'] });
  add('summer_activities', 'js', 4, 0, { title: 'Keep summer ones (tool_2 select)', preset: 'filter_by_labels' });
  add('destinations_text', 'llm', 5, 1, { title: 'Propose destinations (model_1 generate)', prompt: 'Suggest one destination per activity below for a "{{theme}}" vacation, in the same order. Numbered list, place names only.\n\nActivities:\n{{activities}}', map: false });
  add('destinations', 'js', 6, 1, { title: 'Split destinations (tool_2)', preset: 'split_list' });
  add('photo_descriptions', 'llm', 7, 0, { title: 'Describe photo (model_1 generate)', prompt: 'Describe, in one vivid sentence, an imaginary vacation photo of someone doing "{{activity}}" in {{destination}}.' });
  add('photos', 'output', 8, 0, { title: 'Photo descriptions' });
  link('vacation_theme', 'activities_text', 'theme');
  link('activities_text', 'activities', 'text');
  link('activities', 'activity_labels', 'activity');
  link('activities', 'summer_activities', 'items'); link('activity_labels', 'summer_activities', 'labels');
  link('vacation_theme', 'destinations_text', 'theme'); link('summer_activities', 'destinations_text', 'activities');
  link('destinations_text', 'destinations', 'text');
  link('summer_activities', 'photo_descriptions', 'activity'); link('destinations', 'photo_descriptions', 'destination');
  link('photo_descriptions', 'photos', 'value');
  return b.done({ goal: 'Generate queries describing imaginary summer vacation photos.', subtasks: ['Propose activities', 'Keep summer activities', 'Propose destinations', 'Describe a photo per activity and destination'] });
}

// Process 11
function storyWriter() {
  const b = builder('story_writer', 'Story writer', 'Process 11: story spines → designer picks one → paragraph per point → joined story with ending.');
  const { add, link } = b;
  add('character_description', 'input', 0, 0, { title: 'Character description' });
  add('story_spines', 'llm', 1, 0, { title: 'Propose story spines (model_1 generate)', prompt: 'Write a story spine for a short story about this character, as 5 numbered lines following the pattern: Once upon a time… / Every day… / One day… / Because of that… / Until finally…\n\nCharacter: {{character}}', samples: 3, map: false });
  add('story_spine', 'human_select', 2, 0, { title: 'Pick a spine (human select)' });
  add('story_points', 'js', 3, 0, { title: 'Split into points (tool_2)', preset: 'split_list' });
  add('story_paragraphs', 'llm', 4, 0, { title: 'Write paragraph (model_1 expand)', prompt: 'Expand this plot point into one paragraph of a children\'s story (3–4 sentences). Output only the paragraph.\n\nCharacter: {{character}}\nPlot point: {{point}}' });
  add('story', 'js', 5, 0, { title: 'Join paragraphs (tool_2)', preset: 'join' });
  add('story_ending', 'js', 6, 0, { title: 'Append ending (tool_2)', preset: 'append_text' });
  add('final_story', 'output', 7, 0, { title: 'Story' });
  link('character_description', 'story_spines', 'character');
  link('story_spines', 'story_spine', 'options');
  link('story_spine', 'story_points', 'text');
  link('story_points', 'story_paragraphs', 'point'); link('character_description', 'story_paragraphs', 'character');
  link('story_paragraphs', 'story', 'items');
  link('story', 'story_ending', 'text');
  link('story_ending', 'final_story', 'value');
  return b.done({ goal: 'Write a short story about a character the user describes.', subtasks: ['Propose outlines', 'Pick one', 'Write a paragraph per point', 'Join and add an ending'] });
}

await mkdir(new URL('../examples/', import.meta.url), { recursive: true });
const all = { '1-music-chatbot': musicChatbot(), '2-ad-generator': adGenerator(), '3-vacation-photos': vacationPhotos(), '4-story-writer': storyWriter() };
for (const [f, c] of Object.entries(all)) await writeFile(new URL(`../examples/${f}.json`, import.meta.url), JSON.stringify(c, null, 2));
console.log('wrote', Object.keys(all).length, 'examples');
