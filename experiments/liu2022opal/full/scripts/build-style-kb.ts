// System preparation (process 8): npm run build-styles
import { buildStyleKb } from "../server/styleKb.ts";

buildStyleKb().catch((e) => {
  console.error(e);
  process.exit(1);
});
