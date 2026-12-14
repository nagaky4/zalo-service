import express from 'express';
import { config } from './config/index.js';
import { errorHandler } from './middlewares/error.middleware.js';
import { authFailureLimiter, securityHeaders } from './middlewares/security.middleware.js';
import routes from './routes/index.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(securityHeaders);
  app.use(authFailureLimiter);
  app.use(express.json({ limit: config.limits.jsonBody }));
  app.use(routes);
  app.use(errorHandler);
  return app;
}
