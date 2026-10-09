import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3001);
createApp().listen(port, () => console.log(`System X API on http://localhost:${port}`));
