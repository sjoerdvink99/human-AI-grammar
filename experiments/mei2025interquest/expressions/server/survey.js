// @ts-check
// (onboarding_survey_1: artifact record) — fixed survey; the human selects options.
export const ONBOARDING_SURVEY = {
  title: 'Tell us a little about yourself',
  questions: [
    { id: 'domains', topic: 'lifestyle', text: 'What do you usually search for?', multi: true,
      options: ['Electronics & gadgets', 'Clothing & shoes', 'Home & kitchen', 'Outdoor & sports gear', 'Restaurants & food', 'Travel & accommodation', 'Books & media', 'Services (repairs, classes…)'] },
    { id: 'budget', topic: 'budget', text: 'How do you usually think about price?', multi: false,
      options: ['Cheapest option that works', 'Best value for money', 'Willing to pay for premium quality', 'Depends a lot on the item'] },
    { id: 'priorities', topic: 'quality', text: 'What matters most when you compare options?', multi: true,
      options: ['Durability', 'Reviews and ratings', 'Design / looks', 'Brand reputation', 'Speed of delivery / availability', 'Ease of use', 'Technical specifications'] },
    { id: 'values', topic: 'values', text: 'Do any of these values guide your choices?', multi: true,
      options: ['Sustainability / low environmental impact', 'Second-hand or refurbished', 'Local or small businesses', 'Ethical labour practices', 'None in particular'] },
    { id: 'style', topic: 'style', text: 'Which style describes you best?', multi: false,
      options: ['Minimal and functional', 'Classic and timeless', 'Trendy and bold', 'Cosy and comfortable', 'No strong preference'] },
    { id: 'convenience', topic: 'convenience', text: 'How do you prefer to get things?', multi: true,
      options: ['Online with home delivery', 'Pick up in a nearby store', 'Subscription / recurring', 'Rent or borrow instead of buying'] },
  ],
};
