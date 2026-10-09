import { createApp } from './app.js';
import { callModel } from './model.js';

const port = Number(process.env.PORT || 3000);
createApp({ callModel, dataDir: process.env.DATA_DIR || 'data' })
  .listen(port, () => console.log(`Describe-With-Me on http://localhost:${port}`));
