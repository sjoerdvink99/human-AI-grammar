import type { TaskDescription } from "../../../shared/types.ts";

/** task_description_1 — the physical task the simulated performer follows. */
export const POUR_OVER_TASK: TaskDescription = {
  id: "pour-over-coffee",
  title: "Brew a pour-over coffee",
  steps: [
    "Set the dripper on the mug and place a paper filter in the dripper",
    "Add two scoops of ground coffee from the bag into the filter",
    "Pour hot water from the kettle slowly over the grounds",
    "Wait for the coffee to finish dripping into the mug",
    "Remove the dripper from the mug and put it on the plate",
    "Stir the coffee in the mug with the spoon",
  ],
  objects: ["mug", "dripper", "paper filter", "coffee bag", "spoon", "kettle", "plate"],
};
