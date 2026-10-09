// onboarding_survey — setup questions about common search goals and per-item information interests.
export const ONBOARDING_SURVEY = {
  goals: [
    'Buying consumer electronics',
    'Planning travel',
    'Choosing restaurants or recipes',
    'Comparing software or online services',
    'Finding courses or learning resources',
    'Shopping for clothing or outdoor gear',
    'Researching health or fitness products',
    'Choosing books, films, or games',
  ],
  itemQuestions: [
    { id: 'laptop', item: 'Laptop', question: 'When comparing laptops, which information do you want to see?',
      options: ['Price', 'Weight and portability', 'Battery life', 'CPU / GPU performance', 'Screen quality', 'Build quality and keyboard', 'Repairability and upgrade options', 'Expert review verdicts'] },
    { id: 'hotel', item: 'Hotel', question: 'When choosing a hotel, which information do you want to see?',
      options: ['Nightly price', 'Distance to sights or transit', 'Guest rating', 'Cleanliness', 'Breakfast included', 'Cancellation policy', 'Quietness', 'Accessibility'] },
    { id: 'restaurant', item: 'Restaurant', question: 'When choosing a restaurant, which information do you want to see?',
      options: ['Price level', 'Cuisine', 'Vegetarian / vegan options', 'Opening hours', 'Reviews and ratings', 'Reservations', 'Atmosphere', 'Distance'] },
    { id: 'headphones', item: 'Headphones', question: 'When comparing headphones, which information do you want to see?',
      options: ['Price', 'Sound quality', 'Noise cancelling', 'Comfort', 'Battery life', 'Microphone / call quality', 'Durability', 'Codec support'] },
    { id: 'course', item: 'Online course', question: 'When choosing an online course, which information do you want to see?',
      options: ['Cost', 'Duration and time commitment', 'Instructor credentials', 'Certificate', 'Hands-on projects', 'Learner reviews', 'Prerequisites', 'Language'] },
  ],
};
