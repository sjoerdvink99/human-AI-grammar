import type { Prototype, Table } from './types';

export const SAMPLE_PERSONAS: Table = {
  columns: ['id', 'name', 'age', 'occupation', 'profile', 'interests', 'review', 'message'],
  rows: [
    { id: 'p1', name: 'Maya Chen', age: 29, occupation: 'UX researcher', profile: 'Urban professional who cycles to work and cooks on weekends', interests: 'cycling, cooking, podcasts', review: 'Absolutely love it, the battery lasts for days!', message: 'Can I change the delivery address on my order?' },
    { id: 'p2', name: 'Jorge Alvarez', age: 64, occupation: 'Retired teacher', profile: 'Grandparent learning to use a tablet, enjoys gardening', interests: 'gardening, birdwatching', review: 'Well. It works, I suppose. Took three calls to set up.', message: 'This is the second time my package arrived broken. Unacceptable.' },
    { id: 'p3', name: 'Aisha Bello', age: 19, occupation: 'Student', profile: 'First-year engineering student on a tight budget', interests: 'gaming, anime, robotics, coding, mechanical keyboards, synthwave music', review: 'Great, another charger that died after a week. Just perfect.', message: 'i want to cancel' },
    { id: 'p4', name: 'Tom Lindqvist', age: 41, occupation: 'Nurse', profile: 'Works night shifts, two kids', interests: '', review: 'ok', message: 'Do you have the running shoes in size 46? If so I would like to order two pairs.' },
    { id: 'p5', name: 'Priya Natarajan', age: 35, occupation: 'Small business owner', profile: 'Runs an online craft shop and travels for trade fairs', interests: 'crafts, travel, photography', review: 'The camera is decent for the price but the app keeps crashing on my phone and support never answered my emails, which is frustrating because otherwise I would recommend it.', message: 'Just wanted to say your new packaging is lovely :)' },
    { id: 'p6', name: 'Sam Okafor', age: 52, occupation: 'Truck driver', profile: 'On the road most weeks, listens to audiobooks', interests: 'audiobooks, fishing', review: 'Does what it says.', message: 'hello?' },
  ],
};

export const SAMPLE_DESIRED: Table = {
  columns: ['id', 'name', 'sentiment', 'intent'],
  rows: [
    { id: 'p1', name: 'Maya Chen', sentiment: 'positive', intent: 'question' },
    { id: 'p2', name: 'Jorge Alvarez', sentiment: 'neutral', intent: 'complaint' },
    { id: 'p3', name: 'Aisha Bello', sentiment: 'negative', intent: 'cancellation' },
    { id: 'p4', name: 'Tom Lindqvist', sentiment: 'neutral', intent: 'purchase' },
    { id: 'p5', name: 'Priya Natarajan', sentiment: 'negative', intent: 'feedback' },
    { id: 'p6', name: 'Sam Okafor', sentiment: 'positive', intent: 'other' },
  ],
};

export const EMPTY_PROTOTYPE: Prototype = { width: 320, height: 480, components: [] };
