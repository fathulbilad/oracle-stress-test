import { createApp } from './app.js';
import { env } from './config/env.js';

const app = createApp();

app.listen(env.PORT, () => {
  console.log(`OTP Oracle POC API listening on port ${env.PORT}`);
});
