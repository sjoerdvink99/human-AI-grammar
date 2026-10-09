// Sample data so the app is usable on first run. All documents are fictional.
export const seedRubric = {
  title: 'Workshop on Interactive Systems — review form',
  criteria: [
    { id: 'c1', name: 'Originality', description: 'Is the contribution new relative to prior work?', scale: { min: 1, max: 5 } },
    { id: 'c2', name: 'Soundness', description: 'Are the methods and evaluation appropriate and correctly executed?', scale: { min: 1, max: 5 } },
    { id: 'c3', name: 'Clarity', description: 'Is the paper clearly written and well organised?', scale: { min: 1, max: 5 } },
    { id: 'c4', name: 'Significance', description: 'Will the results matter to researchers or practitioners?', scale: { min: 1, max: 5 } },
  ],
};

export const seedDocuments = [
  {
    id: 'd1',
    title: 'TideBoard: Shared Whiteboards for Remote Lab Meetings',
    text: `Remote lab meetings often lose the informal sketching that happens around a physical whiteboard. We present TideBoard, a shared whiteboard that records the order in which ideas are drawn and lets participants replay a meeting as a timeline.

Unlike existing collaborative canvases, TideBoard treats every stroke as an event with an author and a timestamp. Participants can scrub through the meeting, filter by author, and branch from any earlier moment.

We evaluated TideBoard in a two-week field deployment with three research groups (19 participants). Groups held their regular meetings using TideBoard instead of their usual video-call whiteboard. We collected usage logs and conducted semi-structured interviews after the deployment.

Participants replayed meetings mainly to recover decisions they had forgotten. Seven participants reported that branching helped them explore alternatives without erasing a colleague's work. However, two groups stopped using branching after the first week because the branch list became hard to navigate.

Our study has limitations. The deployment was short, all groups came from one university, and we did not compare TideBoard to a baseline tool. Future work should run a longer comparative study.

We contribute the design of an event-based whiteboard, findings from a field deployment, and design implications for replayable collaboration tools.`,
  },
  {
    id: 'd2',
    title: 'Predicting Reading Difficulty for Second-Language Learners with Small Language Models',
    text: `Choosing reading material at the right level is hard for language teachers. We train a small language model to predict the difficulty of a text for learners of English as a second language.

We collected a dataset of 4,200 passages rated by 61 teachers on a six-point scale. We release this dataset under an open licence together with our training code.

Our model, a 120-million-parameter transformer fine-tuned on the ratings, reaches a Spearman correlation of 0.81 with teacher ratings, compared to 0.64 for traditional readability formulas and 0.77 for a much larger general-purpose model prompted without fine-tuning.

We further ran a classroom study in which eight teachers used the model to pick weekly readings for one month. Teachers said the predictions saved time, but they disagreed with the model on texts that contained culturally specific references.

The model has only been tested on English, and teacher ratings may reflect the curricula of the schools in our sample. The classroom study was small and not controlled.

The results suggest that small, specialised models can match larger models on narrow educational tasks while being cheap enough to run on school hardware.`,
  },
  {
    id: 'd3',
    title: 'Glancing at Uncertainty: Visual Encodings for Forecast Ranges on Smartwatches',
    text: `Smartwatches show forecasts such as weather or arrival times, but rarely communicate uncertainty. We compare four visual encodings of forecast ranges designed for very small screens: error bars, gradient bands, discrete dot plots, and a textual range.

In a controlled online experiment, 240 participants viewed simulated watch faces for two seconds and then answered questions about the most likely value and the probability of exceeding a threshold.

Dot plots led to the most accurate probability judgements, while gradient bands were rated as the most visually appealing. Textual ranges were fastest to read but participants systematically underestimated the chance of extreme values.

We used a mixed-effects model with participant as a random effect and report effect sizes with 95% confidence intervals. All materials, data, and analysis scripts are available online.

The experiment used simulated watch faces on a laptop screen rather than real devices, which may change reading behaviour. We also only tested two-second glances.

We derive guidelines for designers of glanceable uncertainty displays and discuss how they extend prior work on uncertainty visualization for larger screens.`,
  },
  {
    id: 'd4',
    title: 'A Conversational Agent for Medication Reminders in Older Adults',
    text: `Many older adults take several medications a day and forget doses. We built a voice-based conversational agent that reminds users to take their medication and asks short follow-up questions about side effects.

The agent uses a large language model to phrase reminders and to interpret free-form answers. A rule-based layer ensures that medication names and times are never changed by the language model.

We tested the agent with twelve older adults living independently for ten days. Participants found the agent friendly, and adherence, as measured by self-report, increased compared to the week before the study.

The study had no control group, and adherence was self-reported, so we cannot attribute the change to the agent. Two participants found the follow-up questions intrusive.

Conversational reminders have been explored before, but our design is the first to combine language-model phrasing with a safety layer for medication data. We discuss privacy concerns raised by caregivers and the need for longer clinical trials.`,
  },
];

export const seedReviewBank = [
  { id: 'b1', recommendation: 'accept', text: 'Summary: The paper presents a well-motivated system and evaluates it carefully.\n\nStrengths: The contribution is clearly novel and the evaluation is rigorous, with open materials that support reproducibility. The writing is clear.\n\nWeaknesses: The discussion of limitations could be expanded slightly.\n\nOverall: A strong paper that I recommend accepting.' },
  { id: 'b2', recommendation: 'accept', text: 'This submission addresses an important problem with a convincing controlled study. The statistical analysis is appropriate and effect sizes are reported. Minor issue: the related work section could position the work more explicitly. I support acceptance.' },
  { id: 'b3', recommendation: 'minor revision', text: 'Summary: The authors propose a new tool and report a field deployment.\n\nStrengths: Interesting design and rich qualitative findings.\n\nWeaknesses: The paper would benefit from clearer reporting of participant demographics and of how interview data were analysed.\n\nRecommendation: minor revision. The requested changes are achievable within the revision period.' },
  { id: 'b4', recommendation: 'minor revision', text: 'The dataset contribution is valuable and the model results are promising. Please clarify how the train and test splits were constructed and add an error analysis. With these changes the paper would be ready for publication.' },
  { id: 'b5', recommendation: 'major revision', text: 'Summary: The work tackles a relevant problem, but the evaluation does not yet support the claims.\n\nWeaknesses: There is no baseline comparison, the sample is small, and outcomes are self-reported. The claims of effectiveness should be weakened or supported with a controlled study.\n\nStrengths: The design is thoughtful and the safety considerations are welcome.\n\nRecommendation: major revision.' },
  { id: 'b6', recommendation: 'major revision', text: 'I appreciate the ambition of this paper, but the novelty relative to prior work is unclear and the study design has confounds. I encourage the authors to add a comparison condition and to discuss related systems in more depth before resubmitting.' },
  { id: 'b7', recommendation: 'reject', text: 'Summary: The paper describes a prototype but provides little evidence for its benefits.\n\nWeaknesses: The evaluation is anecdotal, the contribution overlaps substantially with existing systems, and the writing makes it hard to follow the method.\n\nRecommendation: reject. I hope the comments help the authors develop the work further.' },
  { id: 'b8', recommendation: 'reject', text: 'The topic is relevant, but the submission is not yet ready. The method is not described in enough detail to be reproduced and the results do not support the conclusions. I recommend rejection and encourage a substantially revised submission.' },
];
