import { z } from 'zod';

export const workerHeartbeatSchema = z.object({
  clientId: z.string().trim().min(1, 'clientId is required').max(200),
  hardwareId: z.string().trim().max(512).optional(),
  clientVersion: z.string().trim().max(100).optional(),
  activeSessions: z.number().int().nonnegative().max(100000).default(0),
}).strict();

export const maintenanceModeSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().trim().max(1000).optional(),
}).strict();
