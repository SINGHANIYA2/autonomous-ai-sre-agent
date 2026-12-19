import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { prisma } from './shared/prisma';
import { getRedisConnection } from './shared/queue';
import { errorHandler } from './middleware/errorHandler';
import { correlationIdMiddleware } from './middleware/correlationId';
import { authRouter } from './modules/auth/auth.routes';
import { usersRouter } from './modules/users/users.routes';
import { applicationsRouter } from './modules/applications/applications.routes';
import { integrationsRouter } from './modules/integrations/integrations.routes';
import { incidentsRouter } from './modules/incidents/incidents.routes';
import { detectRouter } from './modules/incidents/detect.routes';
import { investigateRouter } from './modules/incidents/investigate.routes';
import { remediationRouter } from './modules/remediation/remediation.routes';
import { auditRouter } from './modules/audit/audit.routes';
import { securityRouter } from './modules/security/security.routes';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(correlationIdMiddleware);
  app.use(cors({ origin: env.FRONTEND_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(morgan('dev'));

  app.get('/health', async (_req, res) => {
    let dbOk = false;
    let redisOk = false;

    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      dbOk = false;
    }

    try {
      const pong = await getRedisConnection().ping();
      redisOk = pong === 'PONG';
    } catch {
      redisOk = false;
    }

    const healthy = dbOk && redisOk;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      postgres: dbOk ? 'connected' : 'disconnected',
      redis: redisOk ? 'connected' : 'disconnected',
    });
  });

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/users', usersRouter);
  app.use('/api/v1/applications', applicationsRouter);
  app.use('/api/v1', integrationsRouter);
  app.use('/api/v1/incidents', incidentsRouter);
  app.use('/api/v1/incidents', investigateRouter);
  app.use('/api/v1/remediations', remediationRouter);
  app.use('/api/v1', detectRouter);
  app.use('/api/v1/audit', auditRouter);
  app.use('/api/v1/security', securityRouter);

  app.use(errorHandler);
  return app;
}
