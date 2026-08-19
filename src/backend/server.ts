import 'dotenv/config';
import type { Server } from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { UserRole } from '@prisma/client';
import { profileRouter } from './routes/profile.routes';
import { authRouter } from './routes/auth.routes';
import { proxyRouter } from './routes/proxy.routes';
import { groupRouter } from './routes/group.routes';
import { auditRouter } from './routes/audit.routes';
import { syncRouter } from './routes/sync.routes';
import { userRouter } from './routes/user.routes';
import { gologinAccountRouter } from './routes/gologin-account.routes';
import { telemetryRouter } from './routes/telemetry.routes';
import { releaseRouter } from './routes/release.routes';
import { authGuard } from './middleware/auth.guard';
import { rbacGuard } from './middleware/rbac.guard';
import {
  getBackgroundWorkerStatus,
  startBackgroundWorker,
  stopBackgroundWorker,
} from './jobs/background.worker';
import { validateServerEnv } from './config/env';
import { DatabaseHealthRepository } from './repositories/database-health.repository';
import { disconnectPrisma, prisma } from './database/prisma';
import { SessionReaperService } from './services/session-reaper.service';

validateServerEnv();

const app = express();
const databaseHealthRepository = new DatabaseHealthRepository(prisma);
const PORT = Number(process.env.PORT || 4000);
const HOST = process.env.HOST || '127.0.0.1';
const allowedOrigins = (process.env.CLIENT_ORIGINS || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '10mb' }));

const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
const apiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
});
app.use('/api/v1/auth/login', authRateLimit);
app.use('/api/v1', apiRateLimit);

app.get('/api/v1/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'GologinManager Backend Gateway',
    timestamp: new Date().toISOString(),
  });
});

app.get('/api/v1/health/ready', async (_req, res) => {
  try {
    await databaseHealthRepository.assertReachable();
    const worker = getBackgroundWorkerStatus();
    if (!worker.ready) {
      return res.status(503).json({
        status: 'not_ready',
        database: 'ok',
        worker: worker.phase,
        timestamp: new Date().toISOString(),
      });
    }
    return res.json({
      status: 'ready',
      database: 'ok',
      worker: worker.phase,
      timestamp: new Date().toISOString(),
    });
  } catch {
    const worker = getBackgroundWorkerStatus();
    return res.status(503).json({
      status: 'not_ready',
      database: 'unavailable',
      worker: worker.phase,
      timestamp: new Date().toISOString(),
    });
  }
});

app.use('/api/v1/auth', authRouter);
app.use('/api/v1/profiles', authGuard, profileRouter);
app.use('/api/v1/proxies', authGuard, proxyRouter);
app.use('/api/v1/groups', authGuard, groupRouter);
app.use('/api/v1/audit-logs', authGuard, auditRouter);
app.use('/api/v1/sync', authGuard, syncRouter);
app.use('/api/v1/users', authGuard, rbacGuard([UserRole.ADMIN]), userRouter);
app.use('/api/v1/gologin-accounts', authGuard, gologinAccountRouter);
app.use('/api/v1/telemetry', telemetryRouter);
app.use('/api/v1/releases', releaseRouter);

let server: Server | undefined;
let shuttingDown = false;

function listen(): Promise<Server> {
  return new Promise((resolve, reject) => {
    const candidate = app.listen(PORT, HOST);
    const handleError = (error: Error): void => {
      candidate.off('listening', handleListening);
      reject(error);
    };
    const handleListening = (): void => {
      candidate.off('error', handleError);
      resolve(candidate);
    };
    candidate.once('error', handleError);
    candidate.once('listening', handleListening);
  });
}

function closeServer(activeServer: Server | undefined): Promise<void> {
  if (!activeServer) return Promise.resolve();
  return new Promise((resolve, reject) => {
    activeServer.close((error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

async function startGateway(): Promise<void> {
  const worker = await startBackgroundWorker();
  const workerStatus = getBackgroundWorkerStatus();
  if (process.env.NODE_ENV === 'production' && (!worker || !workerStatus.ready)) {
    throw new Error('Graphile Worker is required in production but failed to start');
  }

  // Khởi chạy daemon dọn dẹp lease nền; proxy health do Graphile Worker schedule.
  SessionReaperService.start(60000);

  server = await listen();
  console.log(`GologinManager Gateway Server running on http://${HOST}:${PORT}`);
  console.log(`Health check available at http://${HOST}:${PORT}/api/v1/health`);
}

const shutdown = async (signal: string): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[Gateway] ${signal} received, shutting down`);
  const activeServer = server;
  server = undefined;

  // Dừng background daemon
  SessionReaperService.stop();

  await Promise.all([
    closeServer(activeServer).catch((error: unknown) => {
      console.error('[Gateway] HTTP shutdown failed', error instanceof Error ? error.message : error);
    }),
    stopBackgroundWorker().catch((error: unknown) => {
      console.error('[Gateway] Worker shutdown failed', error instanceof Error ? error.message : error);
    }),
  ]);
  await disconnectPrisma().catch((error: unknown) => {
    console.error('[Gateway] Database shutdown failed', error instanceof Error ? error.message : error);
  });
  process.exit(0);
};

process.once('SIGTERM', () => void shutdown('SIGTERM'));
process.once('SIGINT', () => void shutdown('SIGINT'));

void startGateway().catch(async (error: unknown) => {
  console.error('[Gateway] Startup failed', error instanceof Error ? error.message : error);
  await stopBackgroundWorker().catch(() => undefined);
  await disconnectPrisma().catch(() => undefined);
  process.exitCode = 1;
});
