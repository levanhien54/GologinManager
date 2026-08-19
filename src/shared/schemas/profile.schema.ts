import { z } from 'zod';
import { ProxyProtocol } from '../constants/enums';

export const profileOperatingSystemSchema = z.enum(['win', 'mac', 'lin', 'android']);

const uploadFolderPathSchema = z.string().trim().max(1000);

export const createProfileSchema = z.object({
  name: z.string().trim().min(1, 'Profile name is required').max(100),
  os: profileOperatingSystemSchema.default('win'),
  notes: z.string().max(10000).optional(),
  uploadFolderPath: uploadFolderPathSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
  proxyId: z.string().trim().min(1).max(200).optional(),
  groupId: z.string().trim().min(1).max(200).optional(),
}).strict();

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  notes: z.string().max(10000).optional(),
  uploadFolderPath: uploadFolderPathSchema.nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
  proxyId: z.string().trim().min(1).max(200).nullable().optional(),
  groupId: z.string().trim().min(1).max(200).nullable().optional(),
}).strict().refine((value) => Object.keys(value).length > 0, {
  message: 'At least one profile field is required',
});

export const profileIdParamSchema = z.object({
  id: z.string().trim().min(1).max(200),
}).strict();

export const profileStatusSchema = z.enum(['ACTIVE', 'LOCKED', 'INACTIVE', 'ERROR']);

const positivePageSchema = z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().min(1).max(1_000_000));

export const profileListQuerySchema = z.object({
  status: profileStatusSchema.optional(),
  tag: z.string().trim().min(1).max(100).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  groupId: z.string().trim().min(1).max(200).optional(),
  page: positivePageSchema.default('1'),
  limit: positivePageSchema.pipe(z.number().max(200)).default('50'),
}).strict();

export const reFingerprintSchema = z.object({
  os: profileOperatingSystemSchema.default('win'),
}).strict();

export const createProxySchema = z.object({
  host: z.string().min(1, 'Proxy host is required').max(255),
  port: z.number().int().min(1).max(65535),
  protocol: z.nativeEnum(ProxyProtocol).default(ProxyProtocol.HTTP),
  username: z.string().max(512).optional(),
  password: z.string().max(4096).optional(),
  country: z.string().max(100).optional(),
});

export const startSessionSchema = z.object({
  clientId: z.string().trim().min(1, 'Client id is required').max(200),
  clientIp: z.string().trim().max(64).optional(),
});

export const heartbeatSessionSchema = z.object({
  sessionId: z.string().trim().min(1).max(128),
  clientId: z.string().trim().min(1).max(200),
});

export const abortSessionSchema = heartbeatSessionSchema;

export const batchStartProfilesSchema = z.object({
  profileIds: z.array(z.string().trim().min(1).max(200)).min(1).max(100),
  clientId: z.string().trim().min(1, 'Client id is required').max(200),
  clientIp: z.string().trim().max(64).optional(),
}).strict();

export const batchStopProfilesSchema = z.object({
  profileIds: z.array(z.string().trim().min(1).max(200)).min(1).max(100),
}).strict();

export const cookieItemSchema = z.object({
  name: z.string().min(1).max(4096),
  value: z.string().max(16384),
  domain: z.string().trim().min(1).max(255),
  path: z.string().min(1).max(4096).default('/'),
  expires: z.number().finite().optional(),
  httpOnly: z.boolean().default(false),
  secure: z.boolean().default(false),
  sameSite: z.enum(['Strict', 'Lax', 'None']).optional(),
});

export const setProfileCookiesSchema = z.object({
  cookies: z.union([
    z.string().trim().min(1).max(5 * 1024 * 1024),
    z.array(cookieItemSchema).max(10000),
  ]),
});

export const localStorageSchema = z.record(
  z.string().max(2048),
  z.record(z.string().max(1024), z.string().max(1024 * 1024))
).optional();

export const stopSessionSchema = z.object({
  stopRequestId: z.string().trim().min(1).max(128),
  sessionId: z.string().trim().min(1).max(128),
  clientId: z.string().trim().min(1).max(200),
  cookies: z.array(cookieItemSchema).max(10000).optional(),
  localStorage: localStorageSchema,
  durationSeconds: z.number().finite().nonnegative().max(7 * 24 * 60 * 60).optional(),
});

export const batchReFingerprintSchema = z.object({
  profileIds: z.array(z.string().min(1)).min(1).max(500),
  os: z.enum(['win', 'mac', 'lin', 'android', 'android-cloud', 'ios']).default('win'),
}).strict();

export const batchFreezeSchema = z.object({
  profileIds: z.array(z.string().min(1)).min(1).max(500),
  freeze: z.boolean().default(true),
}).strict();

export const batchAssignProxySchema = z.object({
  profileIds: z.array(z.string().min(1)).min(1).max(500),
  proxyId: z.string().trim().min(1).max(200).nullable().optional(),
  autoAssignFromPool: z.boolean().optional(),
}).strict();

export const batchAssignGroupSchema = z.object({
  profileIds: z.array(z.string().min(1)).min(1).max(500),
  groupId: z.string().trim().min(1).max(200).nullable(),
}).strict();

export const batchUpdateTagsSchema = z.object({
  profileIds: z.array(z.string().min(1)).min(1).max(500),
  tags: z.array(z.string().trim().min(1).max(100)).max(100),
  mode: z.enum(['ADD', 'REMOVE', 'SET']).default('ADD'),
}).strict();

