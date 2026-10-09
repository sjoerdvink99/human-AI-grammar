// Fictional demo profile so the app runs without network access to Google Scholar.
import type { Paper } from "../../shared/types.ts";

const raw: [string, string, number, number][] = [
  ["Sketch2Chart: Turning Hand-Drawn Sketches into Interactive Visualizations", "CHI", 2024, 41],
  ["Conversational Data Analysis with Large Language Models: A Diary Study", "CSCW", 2024, 28],
  ["Explaining Model Uncertainty to Non-Experts through Visual Ensembles", "IEEE VIS", 2023, 77],
  ["Co-Writing Data Stories with AI: How Journalists Negotiate Authorship", "CHI", 2023, 102],
  ["Provenance-Aware Notebooks for Reproducible Exploratory Analysis", "UIST", 2022, 64],
  ["Trust Calibration in AI-Assisted Chart Interpretation", "IEEE VIS", 2022, 89],
  ["Gesture-Based Querying of Large Tables on Tablets", "UIST", 2021, 35],
  ["A Design Space of Natural Language Interfaces for Visualization", "EuroVis", 2021, 156],
  ["Visual Analytics for Detecting Bias in Training Data", "IEEE VIS", 2020, 120],
  ["Mixed-Initiative Dashboard Authoring", "CHI", 2020, 74],
  ["How Novices Read Scatterplots: An Eye-Tracking Study", "EuroVis", 2019, 58],
  ["Collaborative Sensemaking on Shared Wall Displays", "CSCW", 2019, 93],
  ["Generating Alt-Text for Charts with Vision-Language Models", "ASSETS", 2024, 19],
  ["Auditing Recommendation Explanations with Counterfactual Visualizations", "FAccT", 2023, 47],
  ["Teaching Data Literacy with Playful Physicalizations", "TVCG", 2022, 31],
  ["LLM-Generated Code for Visualization: Errors and Repairs", "IEEE VIS", 2024, 22],
];

export const DEMO_PAPERS: Paper[] = raw.map(([title, venue, year, citations], i) => ({
  id: `p${i + 1}`,
  title,
  authors: "A. Researcher, B. Coauthor, C. Collaborator",
  venue,
  year,
  citations,
}));
