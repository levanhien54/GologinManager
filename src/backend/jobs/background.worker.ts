import { run as runWorker, type Runner, type Task, quickAddJob } from 'graphile-worker';
import { ProfileCloudSyncOutboxService } from '../services/profile-cloud-sync-outbox.service';
import { runProxyHealthCheck } from './proxy-cron.worker';
import { processAutomationTask, pollPendingAutomationTasks } from './automation.worker';

export type BackgroundWorkerPhase = 'uninitialized' | 'starting' | 'running' | 'stopped' | 'failed';

export interface BackgroundWorkerStatus {
  ready: boolean;
  phase: BackgroundWorkerPhase;
  reason?: string;
}

let runner: Runner | null = null;
let currentPhase: BackgroundWorkerPhase = 'uninitialized';
let failureReason: string | undefined;

const tasks: Record<string, Task> = {
  syncProfileCookies: async (payload: unknown) => {
    const { profileId } = payload as { profileId: string };
    if (!profileId) return;
    const service = new ProfileCloudSyncOutboxService();
    await service.syncPending(profileId);
  },
  dispatchProfileCookieSync: async () => {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) return;
    const addJob = (identifier: string, payload: unknown, spec?: Parameters<typeof quickAddJob>[3]) => quickAddJob(
      { connectionString },
      identifier,
      payload,
      spec,
    );
    const service = new ProfileCloudSyncOutboxService();
    await service.dispatchPending(addJob);
  },
  proxyHealthCheck: async () => {
    await runProxyHealthCheck();
  },
  executeAutomationTask: async (payload: unknown) => {
    const { taskId } = payload as { taskId: string };
    if (!taskId) return;
    await processAutomationTask(taskId);
  },
  pollAutomationTasks: async () => {
    await pollPendingAutomationTasks();
  },
  scanAnomalies: async () => {
    const { AnomalyDetectorService } = await import('../services/anomaly-detector.service');
    await AnomalyDetectorService.runComprehensiveScan();
  },
  collectServerMetrics: async () => {
    const { ServerMetricsService } = await import('../services/server-metrics.service');
    await ServerMetricsService.collectCurrentMetrics();
  },
};

export async function startBackgroundWorker(): Promise<Runner | undefined> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.warn('[Worker] DATABASE_URL missing, background worker skipped.');
    currentPhase = 'failed';
    failureReason = 'DATABASE_URL is not configured';
    return undefined;
  }

  if (runner) return runner;

  currentPhase = 'starting';
  failureReason = undefined;
  try {
    runner = await runWorker({
      connectionString,
      concurrency: 5,
      noHandleSignals: true,
      taskList: tasks,
      crontab: `
*/2 * * * * dispatchProfileCookieSync
*/5 * * * * proxyHealthCheck
* * * * * pollAutomationTasks
*/2 * * * * scanAnomalies
* * * * * collectServerMetrics
`,
    });
    currentPhase = 'running';
    console.log('[Worker] Graphile Background Worker running (Cookie Outbox Sync & Proxy Cron)');
    return runner;
  } catch (error) {
    currentPhase = 'failed';
    failureReason = error instanceof Error ? error.message : 'Unknown worker startup error';
    console.error('[Worker] Failed to start Graphile Worker:', error);
    return undefined;
  }
}

export async function stopBackgroundWorker(): Promise<void> {
  if (runner) {
    const activeRunner = runner;
    runner = null;
    await activeRunner.stop();
  }
  currentPhase = 'stopped';
  failureReason = undefined;
}

export function getBackgroundWorkerStatus(): BackgroundWorkerStatus {
  return {
    ready: currentPhase === 'running',
    phase: currentPhase,
    ...(failureReason ? { reason: failureReason } : {}),
  };
}
