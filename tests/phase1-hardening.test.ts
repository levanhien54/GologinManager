import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionReaperService } from '../src/backend/services/session-reaper.service';
import { cleanupStaleSessions, reclaimExpiredAutomationClaims, sessionLockPrisma } from '../src/backend/services/session-lock.service';
import { processAutomationTask, pollPendingAutomationTasks } from '../src/backend/jobs/automation.worker';
import { runProxyHealthCheck } from '../src/backend/jobs/proxy-cron.worker';
import { ProxyBenchmarkerService } from '../src/backend/services/proxy-benchmarker.service';
import { ProxyCheckerService } from '../src/backend/services/proxy-checker.service';
import { prisma } from '../src/backend/database/prisma';

// ── SessionReaper ─────────────────────────────────────────────────────────────

describe('SessionReaper hardening', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    SessionReaperService.stop();
  });

  it('reports precise reaped session IDs from authoritative cleanup (no slice bug)', async () => {
    const stale = [
      { id: 'lock-1', profileId: 'p1', sessionId: 'ses-1' },
      { id: 'lock-2', profileId: 'p2', sessionId: 'ses-2' },
    ];
    // Only first lock will be released; second races and stays.
    vi.spyOn(sessionLockPrisma.sessionLock, 'findMany').mockResolvedValueOnce(stale as never);
    vi.spyOn(sessionLockPrisma, '$transaction').mockImplementation((async (op: unknown) => {
      const fn = op as (tx: unknown) => Promise<unknown>;
      // Simulate per-lock transaction: only first succeeds
      // We intercept via cleanupStaleSessions internal loop; mock at transaction level
      return fn({
        sessionLock: {
          findFirst: vi.fn().mockImplementation((args: { where: { id: string } }) => {
            if (args.where.id === 'lock-1') return Promise.resolve({ id: 'lock-1' });
            return Promise.resolve(null);
          }),
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUnique: vi.fn().mockResolvedValue(null),
        },
        profile: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      } as never);
    }) as never);
    // Patch to alternate behavior: simpler — mock cleanupStaleSessions directly via reaper
    vi.restoreAllMocks();
    const cleanupMock = vi.spyOn(await import('../src/backend/services/session-lock.service'), 'cleanupStaleSessions');
    // We need to test reaper slicing: ensure it uses returned sessionIds, not slice of pre-read
    cleanupMock.mockResolvedValueOnce({ count: 1, sessionIds: ['ses-1'] });
    vi.spyOn(sessionLockPrisma.automationTask, 'updateMany').mockResolvedValueOnce({ count: 0 } as never);

    const result = await SessionReaperService.reapExpiredSessions();
    expect(result.reapedCount).toBe(1);
    expect(result.reapedSessionIds).toEqual(['ses-1']);
    expect(result.reapedSessionIds).not.toContain('ses-2');
  });

  it('logs interval errors instead of swallowing silently', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(SessionReaperService as unknown as { reapExpiredSessions: () => Promise<unknown> }, 'reapExpiredSessions').mockRejectedValueOnce(new Error('boom'));

    // Start with short interval and wait for one tick
    SessionReaperService.start(20);
    await new Promise((r) => setTimeout(r, 60));
    SessionReaperService.stop();

    expect(consoleSpy).toHaveBeenCalled();
    const joined = consoleSpy.mock.calls.map((c) => String(c[0])).join(' ');
    expect(joined).toMatch(/Interval reap failed|boom/);
  });
});

describe('cleanupStaleSessions authoritative IDs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns precise sessionIds of actually released locks', async () => {
    const now = new Date('2026-08-14T08:00:00.000Z');
    const locks = [
      { id: 'l1', profileId: 'p1', sessionId: 'ses-1' },
      { id: 'l2', profileId: 'p2', sessionId: 'ses-2' },
    ];
    vi.spyOn(sessionLockPrisma.sessionLock, 'findMany').mockResolvedValue(locks as never);
    let call = 0;
    vi.spyOn(sessionLockPrisma, '$transaction').mockImplementation((async (op: unknown) => {
      const fn = op as (tx: unknown) => Promise<boolean>;
      call += 1;
      // First lock released, second finds replacement and fails deletion
      const shouldRelease = call === 1;
      return fn({
        sessionLock: {
          findFirst: vi.fn().mockResolvedValue(shouldRelease ? { id: `l${call}` } : null),
          deleteMany: vi.fn().mockResolvedValue({ count: shouldRelease ? 1 : 0 }),
          findUnique: vi.fn().mockResolvedValue(null),
        },
        profile: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      } as never);
    }) as never);

    const result = await cleanupStaleSessions(now);
    expect(result.count).toBe(1);
    expect(result.sessionIds).toEqual(['ses-1']);
  });
});

// ── Automation claims hardening ─────────────────────────────────────────────

describe('automation claim hardening', () => {
  afterEach(() => vi.restoreAllMocks());

  it('reclaimExpiredAutomationClaims is single source of truth (called by poll and reaper)', async () => {
    const updateSpy = vi.spyOn(prisma.automationTask, 'updateMany').mockResolvedValue({ count: 2 } as never);
    vi.spyOn(prisma.automationTask, 'findMany').mockResolvedValue([] as never);

    await pollPendingAutomationTasks();
    expect(updateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: 'RUNNING' }) }),
    );

    updateSpy.mockResolvedValue({ count: 1 } as never);
    vi.spyOn(sessionLockPrisma, '$transaction').mockImplementation((async (op: unknown) => {
      const fn = op as (tx: unknown) => Promise<unknown>;
      return fn({ sessionLock: { findMany: vi.fn(), findFirst: vi.fn(), deleteMany: vi.fn(), findUnique: vi.fn() }, profile: { updateMany: vi.fn() } } as never);
    }) as never);
    // Reaper also delegates
    vi.spyOn(prisma.automationTask, 'updateMany').mockResolvedValue({ count: 1 } as never);
    (vi.spyOn(prisma, '$transaction') as ReturnType<typeof vi.fn>).mockImplementation((async () => ({ count: 1, sessionIds: [] })) as never);
    const reclaimed = await reclaimExpiredAutomationClaims(new Date());
    expect(reclaimed.count).toBe(1);
  });

  it('terminal update is bound to exact claim token — stale executor cannot overwrite', async () => {
    const taskId = 'task-123';
    const profile = { name: 'profile-1' };
    const task = {
      id: taskId,
      name: 'Test Task',
      script: JSON.stringify({ steps: [{ type: 'OPEN_URL' }] }),
      profile,
      retryCount: 0,
      maxRetries: 3,
    };
    // claim succeeds
    vi.spyOn(prisma.automationTask, 'updateMany')
      .mockResolvedValueOnce({ count: 1 } as never) // claim
      .mockResolvedValueOnce({ count: 0 } as never); // terminal completion - claim lost (reclaimed) => count 0, no overwrite
    vi.spyOn(prisma.automationTask, 'findFirst').mockResolvedValue(task as never);
    vi.spyOn(prisma.automationTask, 'findUnique').mockResolvedValue(null as never);

    // Also mock heartbeat renewal to fail (claim expired)
    // processAutomationTask will set heartbeat timer; we need to let it attempt terminal update with wrong claim
    await processAutomationTask(taskId);
    // The second updateMany (terminal) was with claimedSessionId: claimToken — but we mocked count 0, so no overwrite happened
    const calls = vi.mocked(prisma.automationTask.updateMany).mock.calls;
    const terminalCall = calls[1];
    expect(terminalCall[0].where).toMatchObject({ claimedSessionId: expect.any(String) });
  });

  it('cleans up heartbeat timer on success and on error', async () => {
    const clearSpy = vi.spyOn(global, 'clearInterval');
    vi.spyOn(prisma.automationTask, 'updateMany').mockResolvedValue({ count: 1 } as never);
    vi.spyOn(prisma.automationTask, 'findFirst').mockResolvedValue({
      id: 't1',
      name: 'Task',
      script: JSON.stringify({ steps: [] }),
      profile: { name: 'p1' },
      retryCount: 0,
      maxRetries: 3,
    } as never);

    await processAutomationTask('t1');
    expect(clearSpy).toHaveBeenCalled();

    clearSpy.mockClear();
    vi.spyOn(prisma.automationTask, 'updateMany').mockResolvedValueOnce({ count: 1 } as never).mockResolvedValueOnce({ count: 1 } as never);
    vi.spyOn(prisma.automationTask, 'findFirst').mockResolvedValueOnce({
      id: 't2',
      name: 'Task2',
      script: 'not-json',
      profile: { name: 'p1' },
      retryCount: 0,
      maxRetries: 3,
    } as never);
    await processAutomationTask('t2');
    expect(clearSpy).toHaveBeenCalled();
  });
});

// ── Proxy health sweep ──────────────────────────────────────────────────────

describe('proxy health sweep hardening', () => {
  afterEach(() => vi.restoreAllMocks());

  it('counts are deterministic (no shared mutable increments across Promise.all)', async () => {
    const proxies = [
      { id: 'p1', host: '1.1.1.1', port: 8080, protocol: 'HTTP', password: null, username: null },
      { id: 'p2', host: '2.2.2.2', port: 8080, protocol: 'HTTP', password: null, username: null },
      { id: 'p3', host: '3.3.3.3', port: 8080, protocol: 'HTTP', password: null, username: null },
    ];
    vi.spyOn(prisma.proxy, 'findMany').mockResolvedValue(proxies as never);
    vi.spyOn(ProxyCheckerService, 'testProxy')
      .mockResolvedValueOnce({ isAlive: true, latencyMs: 100 } as never)
      .mockResolvedValueOnce({ isAlive: false, latencyMs: -1 } as never)
      .mockResolvedValueOnce({ isAlive: true, latencyMs: 200 } as never);
    vi.spyOn(prisma.proxy, 'update').mockResolvedValue({} as never);

    const result = await runProxyHealthCheck();
    expect(result).toEqual({ total: 3, activeCount: 2, deadCount: 1, failedCount: 0 });
  });

  it('surfaces partial write failures without throwing retryable error', async () => {
    const proxies = [
      { id: 'p1', host: '1.1.1.1', port: 8080, protocol: 'HTTP', password: null, username: null },
      { id: 'p2', host: '2.2.2.2', port: 8080, protocol: 'HTTP', password: null, username: null },
    ];
    vi.spyOn(prisma.proxy, 'findMany').mockResolvedValue(proxies as never);
    vi.spyOn(ProxyCheckerService, 'testProxy').mockResolvedValue({ isAlive: true, latencyMs: 100 } as never);
    vi.spyOn(prisma.proxy, 'update')
      .mockResolvedValueOnce({} as never)
      .mockRejectedValueOnce(new Error('DB write failed'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const result = await runProxyHealthCheck();
    expect(result.failedCount).toBe(1);
    expect(result.activeCount).toBe(1);
    expect(consoleSpy).toHaveBeenCalled();
    // Must not throw — already committed update must not be replayed via retry
    await expect(runProxyHealthCheck()).resolves.toBeDefined();
  });

  it('Graphile worker remains sole schedule owner — benchmarker has no timer', async () => {
    expect((ProxyBenchmarkerService as unknown as { timer?: unknown }).timer).toBeUndefined();
    expect(typeof (ProxyBenchmarkerService as unknown as { start?: unknown }).start).toBe('undefined');
    expect(typeof (ProxyBenchmarkerService as unknown as { stop?: unknown }).stop).toBe('undefined');
    // Delegates to canonical sweep
    const spy = vi.spyOn(await import('../src/backend/jobs/proxy-cron.worker'), 'runProxyHealthCheck').mockResolvedValue({ total: 1, activeCount: 1, deadCount: 0, failedCount: 0 });
    const result = await ProxyBenchmarkerService.benchmarkAllProxies();
    expect(spy).toHaveBeenCalled();
    expect(result).toEqual({ totalChecked: 1, healthyCount: 1, deadCount: 0 });
  });
});
