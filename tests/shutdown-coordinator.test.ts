import { describe, expect, it, vi } from 'vitest';
import { createBeforeQuitHandler } from '../src/desktop/main/services/shutdown-coordinator';

function deferred(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (reason: unknown) => void;
} {
  let resolvePromise: (() => void) | undefined;
  let rejectPromise: ((reason: unknown) => void) | undefined;
  const promise = new Promise<void>((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  return {
    promise,
    resolve: () => resolvePromise?.(),
    reject: (reason) => rejectPromise?.(reason),
  };
}

describe('desktop shutdown coordinator', () => {
  it('prevents every repeated quit until durable shutdown is complete', async () => {
    const stopping = deferred();
    const quit = vi.fn();
    const suspendLaunches = vi.fn();
    const suspendAuthOperations = vi.fn();
    const handler = createBeforeQuitHandler({
      suspendAuthOperations,
      resumeAuthOperations: vi.fn(),
      waitForAuthOperations: vi.fn().mockResolvedValue(undefined),
      waitForPendingSessionStops: vi.fn().mockResolvedValue(undefined),
      stopAllSessions: vi.fn().mockReturnValue(stopping.promise),
      suspendLaunches,
      resumeLaunches: vi.fn(),
      quit,
      reportFailure: vi.fn(),
    });
    const firstEvent = { preventDefault: vi.fn() };
    const repeatedEvent = { preventDefault: vi.fn() };

    handler(firstEvent);
    handler(repeatedEvent);

    expect(firstEvent.preventDefault).toHaveBeenCalledOnce();
    expect(repeatedEvent.preventDefault).toHaveBeenCalledOnce();
    expect(suspendAuthOperations).toHaveBeenCalledOnce();
    expect(suspendLaunches).toHaveBeenCalledOnce();
    expect(quit).not.toHaveBeenCalled();

    stopping.resolve();
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());

    const approvedEvent = { preventDefault: vi.fn() };
    handler(approvedEvent);
    expect(approvedEvent.preventDefault).not.toHaveBeenCalled();
  });

  it('allows another guarded attempt after shutdown fails', async () => {
    const stopAllSessions = vi.fn()
      .mockRejectedValueOnce(new Error('spool unavailable'))
      .mockResolvedValueOnce(undefined);
    const resumeLaunches = vi.fn();
    const resumeAuthOperations = vi.fn();
    const reportFailure = vi.fn();
    const quit = vi.fn();
    const handler = createBeforeQuitHandler({
      suspendAuthOperations: vi.fn(),
      resumeAuthOperations,
      waitForAuthOperations: vi.fn().mockResolvedValue(undefined),
      waitForPendingSessionStops: vi.fn().mockResolvedValue(undefined),
      stopAllSessions,
      suspendLaunches: vi.fn(),
      resumeLaunches,
      quit,
      reportFailure,
    });

    handler({ preventDefault: vi.fn() });
    await vi.waitFor(() => expect(reportFailure).toHaveBeenCalledOnce());
    expect(resumeAuthOperations).toHaveBeenCalledOnce();
    expect(resumeLaunches).toHaveBeenCalledOnce();

    handler({ preventDefault: vi.fn() });
    await vi.waitFor(() => expect(quit).toHaveBeenCalledOnce());
    expect(stopAllSessions).toHaveBeenCalledTimes(2);
  });
});
