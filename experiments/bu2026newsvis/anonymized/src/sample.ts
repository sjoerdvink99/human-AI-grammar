// Sample content for trying the app (written for this demo; figures are rounded approximations).
import type { Document } from "../shared/types";

export const SAMPLE_DOCUMENTS: Document[] = [
  {
    id: "d-sample-1",
    title: "The solar surge",
    text: `Solar power has gone from a niche technology to the fastest-growing source of electricity in the world. In 2010 the world had roughly 40 gigawatts of solar panels installed. By 2022 that figure had passed one thousand gigawatts, a twenty-five-fold increase in just twelve years.

The main driver has been cost. The price of solar modules fell by around 90 percent over the last decade, as manufacturing scaled up, especially in China. In many countries a new solar farm is now the cheapest way to add electricity to the grid.

Not everyone is convinced the growth can continue. Grid operators warn that solar produces power only during the day, and that storage and transmission lines have not kept pace. Some regions already curtail solar output on sunny afternoons because the grid cannot absorb it.

Meanwhile, global emissions of carbon dioxide from fossil fuels are still near record highs, at about 35 gigatonnes a year. Analysts say solar alone cannot bend that curve, but combined with wind, batteries and electric vehicles it could make the 2020s the decade in which emissions finally peak.

The conference catering was provided by a local bakery. Tickets for next year's event are on sale now.`,
  },
];

export const SAMPLE_QUESTIONS = ["How fast has solar capacity grown?", "Why did solar get cheaper?", "Can solar reduce emissions?"];
