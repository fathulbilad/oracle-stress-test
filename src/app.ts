import express from 'express';
import { errorMiddleware, notFoundMiddleware } from './middleware/error.middleware.js';
import { apiRateLimitMiddleware } from './middleware/rate-limit.middleware.js';
import { otpRouter } from './otp/otp.routes.js';

export function createApp() {
  const app = express();

  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({ success: true, status: 'ok' });
  });

  app.use('/api', apiRateLimitMiddleware);
  app.use('/api/otp', otpRouter);

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}
