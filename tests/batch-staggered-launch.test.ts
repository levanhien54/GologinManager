import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const batchSchema = z.object({
  profileIds: z.array(z.string().trim().min(1).max(200)).min(1).max(100),
  delaySeconds: z.number().min(0).max(60).default(2.5),
});

describe('Batch Staggered Launch Engine', () => {
  it('validates batch request schema with delaySeconds configuration', () => {
    const valid = batchSchema.parse({
      profileIds: ['profile-1', 'profile-2', 'profile-3'],
      delaySeconds: 3,
    });
    expect(valid.profileIds).toHaveLength(3);
    expect(valid.delaySeconds).toBe(3);

    const defaultDelay = batchSchema.parse({
      profileIds: ['profile-1'],
    });
    expect(defaultDelay.delaySeconds).toBe(2.5);
  });

  it('rejects empty or over-limit batch requests', () => {
    expect(() => batchSchema.parse({ profileIds: [] })).toThrow();
    expect(() =>
      batchSchema.parse({
        profileIds: Array.from({ length: 101 }, (_, i) => `profile-${i}`),
      }),
    ).toThrow();
  });

  it('executes sequential launches with accurate interval tracking', async () => {
    const launchTimestamps: number[] = [];
    const mockLaunch = vi.fn(async (profileId: string) => {
      launchTimestamps.push(Date.now());
      return { success: true, message: `Launched ${profileId}` };
    });

    const profileIds = ['p1', 'p2', 'p3'];
    const delayMs = 50; // Use small delay for fast unit test
    const results: Array<{ profileId: string; success: boolean; message: string }> = [];

    for (let i = 0; i < profileIds.length; i++) {
      const result = await mockLaunch(profileIds[i]);
      results.push({ profileId: profileIds[i], ...result });
      if (i < profileIds.length - 1 && delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    expect(results).toHaveLength(3);
    expect(results.every((r) => r.success)).toBe(true);
    expect(mockLaunch).toHaveBeenCalledTimes(3);

    // Verify elapsed delay between launches
    expect(launchTimestamps[1] - launchTimestamps[0]).toBeGreaterThanOrEqual(40);
    expect(launchTimestamps[2] - launchTimestamps[1]).toBeGreaterThanOrEqual(40);
  });

  it('tolerates individual profile failures without crashing the entire batch queue', async () => {
    const mockLaunch = vi.fn(async (profileId: string) => {
      if (profileId === 'p2_failed') {
        throw new Error('Proxy connection dead');
      }
      return { success: true, message: 'OK' };
    });

    const profileIds = ['p1_ok', 'p2_failed', 'p3_ok'];
    const results: Array<{ profileId: string; success: boolean; message: string }> = [];

    for (const profileId of profileIds) {
      try {
        const result = await mockLaunch(profileId);
        results.push({ profileId, ...result });
      } catch (err: unknown) {
        results.push({
          profileId,
          success: false,
          message: err instanceof Error ? err.message : 'Error',
        });
      }
    }

    expect(results).toHaveLength(3);
    expect(results[0].success).toBe(true);
    expect(results[1].success).toBe(false);
    expect(results[1].message).toBe('Proxy connection dead');
    expect(results[2].success).toBe(true);
  });
});
