// Fictional sample profile used when the scholar URL is "demo" (offline testing).
import type { Paper } from "../shared/types.ts";

const rows: [string, string, number, number, string][] = [
  ["Sketching Data Stories with Natural Language Feedback", "CHI", 2019, 142, "We present a sketch-based tool that turns natural-language feedback into edits of narrative visualizations."],
  ["Mixed-Initiative Chart Recommendation for Novice Analysts", "IEEE VIS", 2019, 98, "A recommender that proposes charts while letting novices steer the recommendation through lightweight critique."],
  ["Explaining Model Errors through Interactive Slicing", "IUI", 2020, 77, "Interactive data slicing helps practitioners discover subgroups where machine-learning models fail."],
  ["Co-writing Analytical Reports with Language Models", "CHI", 2021, 210, "A study of how analysts co-write data reports with large language models and where they lose control of the narrative."],
  ["Provenance-Aware Notebooks for Collaborative Analysis", "CSCW", 2020, 64, "Notebooks that capture analytic provenance so collaborators can understand and reuse each other's reasoning."],
  ["Steering Generative Models with Structured Intent", "UIST", 2022, 133, "Structured intent representations give users fine control over generative model outputs in creative tasks."],
  ["When Do Users Trust AI-Generated Insights?", "CHI", 2022, 121, "A large online experiment on how provenance cues and uncertainty displays shape trust in automatically generated insights."],
  ["Visual Diffing of Model Versions", "IEEE VIS", 2021, 45, "A visual analytics system for comparing the behavior of successive machine-learning model versions."],
  ["Teaching Data Literacy with Conversational Agents", "L@S", 2021, 38, "A conversational tutor that scaffolds students' data-literacy reasoning in introductory statistics courses."],
  ["Grammar-Based Specification of Human-AI Workflows", "UIST", 2023, 57, "A declarative grammar for describing how humans and models exchange representations in AI-assisted workflows."],
  ["Auditing Automated Insight Systems for Bias", "FAccT", 2023, 69, "An audit framework revealing how automated insight systems over-represent majority subgroups."],
  ["Interactive Refinement of LLM-Generated Visualizations", "IEEE VIS", 2023, 88, "Users refine LLM-generated charts through direct manipulation that is translated back into model instructions."],
  ["Designing for Appropriate Reliance in Analytics Copilots", "CHI", 2024, 52, "Design guidelines and a field study on calibrating reliance on AI copilots in data analysis."],
  ["Narrative Scaffolds for Scientific Communication", "CSCW", 2024, 19, "Scaffolds help scientists turn a body of work into a coherent narrative for talks and statements."],
  ["Evaluating Generative Analytics at Scale", "TVCG", 2024, 27, "A benchmark and evaluation protocol for generative analytics assistants across 40 real datasets."],
];

export const DEMO_PAPERS: Paper[] = rows.map(([title, venue, year, citations, abstract], i) => ({
  id: `p${i + 1}`,
  title,
  authors: "A. Researcher, B. Coauthor, C. Collaborator",
  venue,
  year,
  citations,
  abstract,
}));
