// Fictional sample documents (user-interview notes) for trying the workspace.
export const SAMPLE_DOCS = [
  {
    title: 'Interview — Priya (operations manager)',
    text: `Priya manages a team of twelve field technicians and spends most mornings reconciling schedules.

She said the biggest frustration is that scheduling lives in three places: a shared spreadsheet, the dispatch tool, and people's personal calendars. "Every Monday I lose two hours just making the three agree."

Notifications are a sore point. Technicians get too many automated messages and have started ignoring them, which means urgent changes get missed. She would like a way to mark something as truly urgent.

On reporting, she exports data to Excel every Friday to build a weekly summary for her director. She described the export as clunky because column names change between versions.

She likes the mobile app's offline mode and said it is the main reason the team adopted the product at all. Trust in the data is still low because sync conflicts sometimes overwrite technicians' notes.`,
  },
  {
    title: 'Interview — Marco (field technician)',
    text: `Marco has been a technician for six years and uses the mobile app all day.

He relies on offline mode in basements and rural sites. When he comes back online, the app sometimes shows a "sync conflict" and he has had his job notes disappear twice. Since then he writes notes on paper first, which doubles the work.

He gets "maybe forty notifications a day", most of them irrelevant. He muted the app and now checks it manually between jobs.

Marco wishes he could see the next two jobs with travel time, rather than only the current job. He said onboarding was quick and the interface is simple enough, but photo uploads are slow on cellular connections.`,
  },
  {
    title: 'Interview — Hannah (director of service)',
    text: `Hannah oversees three regional teams and reads the weekly summaries her managers send.

She does not log into the product herself; she relies on spreadsheets that managers build by exporting data. The numbers often disagree between regions because each manager cleans the export differently. She wants one dashboard she can trust.

She is concerned about technician burnout. Overtime has increased and she suspects that inefficient scheduling and repeated work (re-entering notes) are part of the cause.

Budget is tight; any new tool must replace something rather than add to the stack. She would pay more for reliable data and fewer manual reports.`,
  },
  {
    title: 'Interview — Sam (dispatcher)',
    text: `Sam assigns incoming jobs to technicians throughout the day.

The dispatch tool does not know about technicians' calendars, so Sam phones people to confirm availability. "Half my day is calling people to ask if they're free."

Sam sends many of the notifications technicians receive and admitted that most are copies of the same update. There is no way to target a single technician or flag urgency, so Sam broadcasts to everyone.

Sam would like suggested assignments based on location and skills. Sam also mentioned that the spreadsheet export breaks formulas because dates are exported as text.`,
  },
];
