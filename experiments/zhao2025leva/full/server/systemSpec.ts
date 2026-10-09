// system_spec_1: developer-side configuration describing the existing VA interface.
import type { SystemSpec } from "../shared/types.ts";

export const SYSTEM_SPEC: SystemSpec = {
  name: "Hotel Review Explorer",
  dataset: {
    name: "European hotel reviews 2023–2024",
    description: "Guest reviews of hotels in five European cities, one row per review.",
    fields: [
      { name: "id", type: "integer", description: "review identifier" },
      { name: "hotel", type: "categorical", description: "hotel name" },
      { name: "city", type: "categorical", description: "Lisbon, Paris, Berlin, Rome or Amsterdam" },
      { name: "category", type: "categorical", description: "Budget, Midscale or Luxury" },
      { name: "date", type: "temporal", description: "date of stay" },
      { name: "price", type: "quantitative", description: "nightly price in EUR" },
      { name: "rating", type: "quantitative", description: "guest rating from 1 to 5 in half steps" },
      { name: "text", type: "text", description: "free-text review" },
    ],
  },
  views: [
    {
      id: "scatter",
      title: "Price vs. rating",
      chart: "scatterplot",
      encodings: [
        { channel: "x position", field: "price", description: "nightly price, linear scale" },
        { channel: "y position", field: "rating", description: "guest rating 1–5 (jittered slightly)" },
        { channel: "color", field: "category", description: "Budget, Midscale, Luxury" },
      ],
      interactions: ["drag a rectangle to brush-select reviews"],
    },
    {
      id: "bar",
      title: "Reviews per city",
      chart: "bar chart",
      encodings: [
        { channel: "x position", field: "city", description: "one bar per city" },
        { channel: "bar height", field: "count", description: "number of reviews" },
        { channel: "bar fill shade", field: "mean rating", description: "darker = higher mean rating" },
        { channel: "overlay bar", field: "selected count", description: "reviews in the current selection" },
      ],
      interactions: ["click a bar to select a city; shift-click to add cities"],
    },
    {
      id: "timeline",
      title: "Monthly reviews and mean rating",
      chart: "bar + line chart",
      encodings: [
        { channel: "x position", field: "date (month)", description: "months from Jan 2023 to Dec 2024" },
        { channel: "bar height", field: "count", description: "number of reviews per month" },
        { channel: "line", field: "mean rating", description: "monthly mean rating on a 1–5 axis" },
      ],
      interactions: ["drag horizontally to select a time range"],
    },
    {
      id: "table",
      title: "Review texts",
      chart: "table",
      encodings: [{ channel: "rows", field: "text", description: "reviews in the current selection with city, price and rating" }],
      interactions: ["click a row to select that single review"],
    },
  ],
  links: [
    { from: "scatter", to: "bar", description: "brushed reviews appear as the dark overlay in each city bar" },
    { from: "scatter", to: "timeline", description: "brushed reviews are drawn as an overlay per month" },
    { from: "bar", to: "scatter", description: "points of unselected cities are faded" },
    { from: "timeline", to: "table", description: "the table lists the reviews in any active selection" },
  ],
};
