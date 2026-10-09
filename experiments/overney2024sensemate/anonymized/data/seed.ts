import type { Codebook, Doc } from '../shared/types.ts';

/** r2: sample codebook (fixed category set). */
export const seedCodebook: Codebook = {
  name: 'Remote work experiences',
  codes: [
    {
      id: 'autonomy',
      name: 'Autonomy',
      definition: 'The participant describes control over when, where, or how they do their work.',
      example: '"I can finally block out my mornings for deep work without anyone booking over it."',
    },
    {
      id: 'isolation',
      name: 'Isolation',
      definition: 'Feelings of loneliness, disconnection from colleagues, or missing informal contact.',
      example: '"Some weeks the only voices I hear are on video calls."',
    },
    {
      id: 'boundaries',
      name: 'Work–life boundaries',
      definition: 'Blurring or deliberate separation of work time/space from personal life.',
      example: '"My kitchen table is my office, so work never really ends."',
    },
    {
      id: 'communication',
      name: 'Communication friction',
      definition: 'Difficulties or workarounds in coordinating with others: delays, misunderstandings, tool overload.',
      example: '"A two-minute question turns into a day of back-and-forth on chat."',
    },
    {
      id: 'wellbeing',
      name: 'Wellbeing',
      definition: 'Physical or mental health effects, positive or negative, attributed to the work arrangement.',
      example: '"Without the commute I sleep an hour longer and actually exercise."',
    },
    {
      id: 'career',
      name: 'Career visibility',
      definition: 'Concerns or opportunities about being noticed, promoted, mentored, or developing skills.',
      example: '"I worry that the people in the office get the interesting projects."',
    },
  ],
};

/** r1: sample corpus. */
export const seedDocuments: Doc[] = [
  {
    id: 'p01',
    title: 'Interview P01 — software engineer',
    text: `I switched to fully remote about two years ago. The biggest change is that I decide when I do focused work; I usually keep my mornings free of meetings and nobody questions it.
On the other hand, I barely know the people who joined after me. We only meet in stand-ups, and there is no small talk before or after.
My apartment is small, so my desk is in the bedroom. Some evenings I notice I am still answering messages at eleven, which is not healthy.
Getting answers is slower than in the office. A quick question to another team can sit unanswered for a whole afternoon, and then we jump on a call anyway.
I do sleep better, and I started running at lunchtime because I no longer commute.
What worries me is promotions. My manager is in another country, and I am not sure she sees the work I do beyond the tickets.`,
  },
  {
    id: 'p02',
    title: 'Interview P02 — customer support lead',
    text: `Our team is hybrid: two days in the office, three at home. I like that I can pick which days I come in depending on my schedule.
At home I have a separate room with a door, and when I close it at six, work is over. That rule took me a year to learn.
The hardest part is onboarding new hires. They cannot overhear how we handle difficult customers, so they ask the same questions over and over in chat.
We use four different messaging tools, and important decisions get lost between them.
I feel more connected on office days; on home days I sometimes realise I have not spoken to anyone except customers.
Honestly my stress levels are lower overall, mostly because I can take a short walk between calls.`,
  },
  {
    id: 'p03',
    title: 'Interview P03 — junior data analyst',
    text: `I started this job remotely, straight out of university. I have met my team in person exactly twice.
Learning has been hard. When I am stuck I hesitate to message seniors because I do not want to interrupt them, so I lose hours.
I think people who sit near the director get noticed more. In meetings I am a small square on the screen and rarely speak.
I live with roommates, so I work from my bed sometimes, and the days blur together.
The flexibility is nice: I can go to the gym at two in the afternoon and finish my analysis in the evening.
But some weeks I feel really lonely, and I have started to wonder if this job is right for me.`,
  },
  {
    id: 'p04',
    title: 'Open feedback — operations survey',
    text: `Please stop scheduling meetings at 8am for people in other time zones; it ruins the whole day.
Having no commute has given me back ten hours a week, which I spend with my kids.
Documentation is scattered everywhere and nobody knows which version is current.
I would like the option to work from the office one day a week to see colleagues.
I feel trusted to manage my own time, and that makes me more motivated.
It is hard to switch off when the laptop is always on the dining table.`,
  },
];
