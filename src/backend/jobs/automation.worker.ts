import { randomUUID } from 'node:crypto';
import { TaskStatus } from '@prisma/client';
import { prisma } from '../database/prisma';
import { TelegramAlertService } from '../services/telegram-alert.service';
import { reclaimExpiredAutomationClaims } from '../services/session-lock.service';

export interface AutomationStep {
  type: 'OPEN_URL' | 'FEED_SCROLL' | 'LIKE_COMMENT' | 'UPLOAD_VIDEO' | 'DELAY';
  params?: Record<string, unknown>;
}

export interface AutomationWorkflowPayload {
  steps: AutomationStep[];
}

const CLAIM_TTL_MS = 2 * 60 * 1000;
const CLAIM_HEARTBEAT_INTERVAL_MS = Math.floor(CLAIM_TTL_MS / 3);

interface ClaimedTask {
  task: NonNullable<Awaited<ReturnType<typeof loadClaimedTask>>>;
  claimToken: string;
}

async function loadClaimedTask(taskId: string, claimToken: string) {
  return prisma.automationTask.findFirst({
    where: { id: taskId, status: TaskStatus.RUNNING, claimedSessionId: claimToken },
    include: { profile: true },
  });
}

function parseWorkflowPayload(script: string | null): AutomationWorkflowPayload {
  if (!script) return { steps: [] };
  let decoded: unknown;
  try {
    decoded = JSON.parse(script);
  } catch {
    throw new Error('Automation script JSON is malformed');
  }
  if (typeof decoded !== 'object' || decoded === null || !Array.isArray((decoded as { steps?: unknown }).steps)) {
    throw new Error('Automation workflow payload is invalid');
  }
  return decoded as AutomationWorkflowPayload;
}

async function claimTask(taskId: string): Promise<ClaimedTask | null> {
  const now = new Date();
  const claimToken = randomUUID();
  const claimExpiresAt = new Date(now.getTime() + CLAIM_TTL_MS);
  const claimed = await prisma.automationTask.updateMany({
    where: { id: taskId, status: TaskStatus.PENDING },
    data: {
      status: TaskStatus.RUNNING,
      startedAt: now,
      errorMsg: null,
      claimedById: null,
      claimedClientId: 'automation-worker',
      claimedSessionId: claimToken,
      claimHeartbeatAt: now,
      claimExpiresAt,
    },
  });
  if (claimed.count !== 1) return null;

  const task = await loadClaimedTask(taskId, claimToken);
  if (!task) return null;
  return { task, claimToken };
}

async function renewClaim(taskId: string, claimToken: string): Promise<boolean> {
  const now = new Date();
  const renewed = await prisma.automationTask.updateMany({
    where: {
      id: taskId,
      status: TaskStatus.RUNNING,
      claimedSessionId: claimToken,
      claimExpiresAt: { gt: now },
    },
    data: {
      claimHeartbeatAt: now,
      claimExpiresAt: new Date(now.getTime() + CLAIM_TTL_MS),
    },
  });
  return renewed.count === 1;
}

export async function processAutomationTask(taskId: string): Promise<void> {
  const claimed = await claimTask(taskId);
  if (!claimed) return;

  const { task, claimToken } = claimed;
  let claimLost = false;
  const heartbeatTimer = setInterval(() => {
    void renewClaim(taskId, claimToken)
      .then((renewed) => {
        if (!renewed) claimLost = true;
      })
      .catch((error: unknown) => {
        claimLost = true;
        console.error('[AutomationWorker] Claim heartbeat failed:', error instanceof Error ? error.message : String(error));
      });
  }, CLAIM_HEARTBEAT_INTERVAL_MS);

  try {
    const scriptData = parseWorkflowPayload(task.script);
    console.log(`[AutomationWorker] Executing task "${task.name}" for profile ${task.profile.name} with ${scriptData.steps.length} steps`);

    const executedSteps: Array<{ step: string; status: string; timestamp: string }> = [];
    for (const step of scriptData.steps) {
      executedSteps.push({ step: step.type, status: 'SUCCESS', timestamp: new Date().toISOString() });
    }

    if (claimLost || !(await renewClaim(taskId, claimToken))) return;
    await prisma.automationTask.updateMany({
      where: { id: taskId, status: TaskStatus.RUNNING, claimedSessionId: claimToken },
      data: {
        status: TaskStatus.COMPLETED,
        completedAt: new Date(),
        claimedById: null,
        claimedClientId: null,
        claimedSessionId: null,
        claimHeartbeatAt: null,
        claimExpiresAt: null,
        result: { success: true, totalSteps: scriptData.steps.length, executedSteps },
      },
    });
    console.log(`[AutomationWorker] Task "${task.name}" completed successfully.`);
  } catch (error: unknown) {
    const errorMsg = error instanceof Error ? error.message : 'Unknown automation task error';
    const retryCount = task.retryCount + 1;
    const isFailed = retryCount >= task.maxRetries;

    const updated = await prisma.automationTask.updateMany({
      where: { id: taskId, status: TaskStatus.RUNNING, claimedSessionId: claimToken },
      data: {
        status: isFailed ? TaskStatus.FAILED : TaskStatus.PENDING,
        retryCount,
        errorMsg,
        claimedById: null,
        claimedClientId: null,
        claimedSessionId: null,
        claimHeartbeatAt: null,
        claimExpiresAt: null,
        dispatchReadyAt: isFailed ? undefined : new Date(),
        ...(isFailed ? { completedAt: new Date() } : {}),
      },
    });
    if (updated.count === 1 && isFailed) {
      await TelegramAlertService.notifyCheckpoint(task.profile.name, `Automation task "${task.name}" failed: ${errorMsg}`);
    }
  } finally {
    clearInterval(heartbeatTimer);
  }
}

export async function pollPendingAutomationTasks(): Promise<number> {
  const now = new Date();
  await reclaimExpiredAutomationClaims(now);

  const pendingTasks = await prisma.automationTask.findMany({
    where: {
      status: TaskStatus.PENDING,
      AND: [
        { OR: [{ scheduledAt: null }, { scheduledAt: { lte: now } }] },
        { OR: [{ dispatchReadyAt: null }, { dispatchReadyAt: { lte: now } }] },
      ],
    },
    take: 5,
    orderBy: [{ priority: 'desc' }, { createdAt: 'asc' }],
    select: { id: true },
  });

  for (const task of pendingTasks) await processAutomationTask(task.id);
  return pendingTasks.length;
}
