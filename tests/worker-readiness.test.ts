import { afterEach, describe, expect, it } from 'vitest';
import {
  getBackgroundWorkerStatus,
  startBackgroundWorker,
  stopBackgroundWorker,
} from '../src/backend/jobs/background.worker';

const originalDatabaseUrl = process.env.DATABASE_URL;

afterEach(async () => {
  if (originalDatabaseUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalDatabaseUrl;
  await stopBackgroundWorker();
});

describe('Graphile Worker readiness state', () => {
  it('reports failed and not ready when DATABASE_URL is unavailable', async () => {
    delete process.env.DATABASE_URL;

    await expect(startBackgroundWorker()).resolves.toBeUndefined();

    expect(getBackgroundWorkerStatus()).toEqual(expect.objectContaining({
      phase: 'failed',
      ready: false,
      reason: 'DATABASE_URL is not configured',
    }));
  });
});
