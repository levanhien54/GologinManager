import { randomUUID } from 'node:crypto';
import axios from 'axios';
import { safeStorage } from 'electron';
import Store from 'electron-store';
import { z } from 'zod';
import { stopSessionSchema } from '@shared/schemas/profile.schema';
import { logger } from '../utils/logger';
import { gatewayAuthService } from './gateway-auth.service';

export const SESSION_STOP_SPOOL_MAX_ENTRIES = 20;
export const SESSION_STOP_SPOOL_MAX_BYTES = 8 * 1024 * 1024;
export const SESSION_STOP_REQUEST_TIMEOUT_MS = 15_000;

const DELIVERY_ATTEMPTS = 3;
const RETRY_DELAYS_MS = [250, 1_000] as const;
const TERMINAL_HTTP_STATUSES = new Set([400, 403, 404, 409, 422]);

const profileIdSchema = z.string().trim().min(1).max(200);
const ownerUserIdSchema = z.string().trim().min(1).max(200);
const capacityRequestSchema = z.object({
  reservedEntries: z.number().int().nonnegative(),
  estimatedBytes: z.number().int().nonnegative(),
}).strict();
const reservationIdSchema = z.string().uuid();

const encryptedEnvelopeSchema = z.object({
  version: z.literal(1),
  profileId: profileIdSchema,
  ownerUserId: ownerUserIdSchema,
  payload: stopSessionSchema,
}).strict();

const failureCodeSchema = z.enum([
  'AUTH_REQUIRED',
  'AUTH_REFRESH_FAILED',
  'CORRUPT_PAYLOAD',
  'HTTP_TERMINAL',
  'HTTP_TRANSIENT',
  'SECURE_STORAGE_UNAVAILABLE',
]);

const storedEntrySchema = z.object({
  id: z.string().uuid(),
  state: z.enum(['pending', 'dead-letter']),
  ready: z.boolean(),
  ciphertext: z.string().min(1),
  encryptedBytes: z.number().int().positive(),
  attempts: z.number().int().nonnegative(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  lastAttemptAt: z.string().datetime().optional(),
  lastHttpStatus: z.number().int().min(100).max(599).optional(),
  lastFailure: failureCodeSchema.optional(),
}).strict().superRefine((entry, context) => {
  if (Buffer.byteLength(entry.ciphertext, 'utf8') !== entry.encryptedBytes) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['encryptedBytes'],
      message: 'Encrypted byte metadata does not match the stored ciphertext',
    });
  }
});

type StoredEntry = z.infer<typeof storedEntrySchema>;
type EncryptedEnvelope = z.infer<typeof encryptedEnvelopeSchema>;
export type SessionStopPayload = z.infer<typeof stopSessionSchema>;
export type SessionStopFailureCode = z.infer<typeof failureCodeSchema>;

interface SessionStopStoreState {
  entries: StoredEntry[];
}

export interface SessionStopSpoolPersistence {
  readEntries: () => unknown;
  writeEntries: (entries: readonly StoredEntry[]) => void;
}

export interface SessionStopSpoolEncryption {
  isEncryptionAvailable: () => boolean;
  encryptString: (plaintext: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

export interface SessionStopSpoolHttpClient {
  post: (
    url: string,
    data: unknown,
    config: { timeout: number; headers: Record<string, string> },
  ) => Promise<void>;
}

export interface SessionStopSpoolAuth {
  getCredentialOwnerUserId: () => string | null;
  refresh: () => Promise<{ accessToken: string }>;
}

export interface SessionStopSpoolLog {
  info: (message: string, metadata: Record<string, unknown>) => void;
  warn: (message: string, metadata: Record<string, unknown>) => void;
}

export interface SessionStopSpoolDependencies {
  persistence: SessionStopSpoolPersistence;
  encryption: SessionStopSpoolEncryption;
  http: SessionStopSpoolHttpClient;
  auth: SessionStopSpoolAuth;
  baseUrl: string;
  now: () => Date;
  newId: () => string;
  delay: (milliseconds: number) => Promise<void>;
  log: SessionStopSpoolLog;
}

export interface StageSessionStopInput {
  profileId: string;
  ownerUserId: string;
  payload: unknown;
}

export interface SessionStopSpoolMetadata {
  id: string;
  state: 'pending' | 'dead-letter';
  ready: boolean;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  encryptedBytes: number;
  lastHttpStatus?: number;
  lastFailure?: SessionStopFailureCode;
}

export interface SessionStopSpoolReservation {
  id: string;
  estimatedBytes: number;
}

export type SessionStopDeliveryOutcome =
  | 'delivered'
  | 'pending'
  | 'dead-letter'
  | 'not-found'
  | 'not-ready'
  | 'owner-mismatch';

export interface SessionStopDeliveryResult {
  entryId: string;
  outcome: SessionStopDeliveryOutcome;
  attempts: number;
  httpStatus?: number;
  failure?: SessionStopFailureCode;
}

export interface SessionStopDrainResult {
  processed: number;
  delivered: number;
  pending: number;
  deadLettered: number;
  skippedOwner: number;
}

interface InternalDeliveryResult extends SessionStopDeliveryResult {
  accessToken?: string;
}

export class SessionStopSpoolError extends Error {
  constructor(
    readonly code:
      | 'ENCRYPTION_UNAVAILABLE'
      | 'RESERVATION_EXCEEDED'
      | 'RESERVATION_NOT_FOUND'
      | 'SPOOL_CORRUPT'
      | 'SPOOL_LIMIT_EXCEEDED',
    message: string,
  ) {
    super(message);
    this.name = 'SessionStopSpoolError';
  }
}

function publicMetadata(entry: StoredEntry): SessionStopSpoolMetadata {
  return {
    id: entry.id,
    state: entry.state,
    ready: entry.ready,
    attempts: entry.attempts,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    encryptedBytes: entry.encryptedBytes,
    ...(entry.lastHttpStatus === undefined ? {} : { lastHttpStatus: entry.lastHttpStatus }),
    ...(entry.lastFailure === undefined ? {} : { lastFailure: entry.lastFailure }),
  };
}

function publicDeliveryResult(result: InternalDeliveryResult): SessionStopDeliveryResult {
  return {
    entryId: result.entryId,
    outcome: result.outcome,
    attempts: result.attempts,
    ...(result.httpStatus === undefined ? {} : { httpStatus: result.httpStatus }),
    ...(result.failure === undefined ? {} : { failure: result.failure }),
  };
}

function axiosStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined;
}

function isTransientHttpFailure(status: number | undefined): boolean {
  return status === undefined || status === 408 || status === 425 || status === 429 || status >= 500;
}

function isTerminalHttpFailure(status: number): boolean {
  return TERMINAL_HTTP_STATUSES.has(status) || (status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 425 && status !== 429);
}

function defaultDelay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

const electronStore = new Store<SessionStopStoreState>({
  name: 'session-stop-spool',
  defaults: { entries: [] },
});

const defaultDependencies: SessionStopSpoolDependencies = {
  persistence: {
    readEntries: () => electronStore.get('entries'),
    writeEntries: (entries) => electronStore.set('entries', [...entries]),
  },
  encryption: safeStorage,
  http: {
    post: async (url, data, config) => {
      await axios.post(url, data, config);
    },
  },
  auth: {
    getCredentialOwnerUserId: () => gatewayAuthService.getCredentialOwnerUserId(),
    refresh: () => gatewayAuthService.refresh(),
  },
  baseUrl: gatewayAuthService.baseUrl,
  now: () => new Date(),
  newId: () => randomUUID(),
  delay: defaultDelay,
  log: {
    info: (message, metadata) => logger.info(message, metadata),
    warn: (message, metadata) => logger.warn(message, metadata),
  },
};

export class SessionStopSpoolService {
  private readonly deliveryInFlight = new Map<string, Promise<InternalDeliveryResult>>();
  private readonly profileDrainInFlight = new Map<string, Promise<SessionStopDrainResult>>();
  private readonly reservations = new Map<string, number>();
  private drainInFlight: Promise<SessionStopDrainResult> | null = null;

  constructor(private readonly dependencies: SessionStopSpoolDependencies = defaultDependencies) {}

  isAvailable(): boolean {
    return this.dependencies.encryption.isEncryptionAvailable();
  }

  private capacityAllows(
    entries: readonly StoredEntry[],
    additionalEntries: number,
    additionalBytes: number,
    excludedReservationId?: string,
  ): boolean {
    let reservedEntries = 0;
    let reservedBytes = 0;
    for (const [reservationId, estimatedBytes] of this.reservations) {
      if (reservationId === excludedReservationId) continue;
      reservedEntries += 1;
      reservedBytes += estimatedBytes;
    }
    const storedBytes = entries.reduce((total, entry) => total + entry.encryptedBytes, 0);
    return entries.length + reservedEntries + additionalEntries <= SESSION_STOP_SPOOL_MAX_ENTRIES
      && storedBytes + reservedBytes + additionalBytes <= SESSION_STOP_SPOOL_MAX_BYTES;
  }

  hasCapacity(reservedEntries = 1, estimatedBytes = 0): boolean {
    const reservation = capacityRequestSchema.safeParse({ reservedEntries, estimatedBytes });
    if (!reservation.success) return false;
    try {
      if (!this.dependencies.encryption.isEncryptionAvailable()) return false;
      const entries = this.readEntries();
      return this.capacityAllows(
        entries,
        reservation.data.reservedEntries,
        reservation.data.estimatedBytes,
      );
    } catch {
      return false;
    }
  }

  reserve(estimatedBytes = 0): SessionStopSpoolReservation | null {
    const request = capacityRequestSchema.safeParse({ reservedEntries: 1, estimatedBytes });
    if (!request.success || !this.hasCapacity(1, request.data.estimatedBytes)) return null;
    const parsedId = reservationIdSchema.safeParse(this.dependencies.newId());
    if (!parsedId.success || this.reservations.has(parsedId.data)) return null;
    this.reservations.set(parsedId.data, request.data.estimatedBytes);
    return { id: parsedId.data, estimatedBytes: request.data.estimatedBytes };
  }

  updateReservation(
    reservationId: string,
    estimatedBytes: number,
  ): SessionStopSpoolReservation | null {
    const parsedId = reservationIdSchema.safeParse(reservationId);
    const request = capacityRequestSchema.safeParse({ reservedEntries: 1, estimatedBytes });
    if (!parsedId.success || !request.success || !this.reservations.has(parsedId.data)) return null;
    try {
      if (!this.dependencies.encryption.isEncryptionAvailable()) return null;
      const entries = this.readEntries();
      if (!this.capacityAllows(entries, 1, request.data.estimatedBytes, parsedId.data)) return null;
      this.reservations.set(parsedId.data, request.data.estimatedBytes);
      return { id: parsedId.data, estimatedBytes: request.data.estimatedBytes };
    } catch {
      return null;
    }
  }

  releaseReservation(reservationId: string): boolean {
    const parsedId = reservationIdSchema.safeParse(reservationId);
    return parsedId.success && this.reservations.delete(parsedId.data);
  }

  estimateStageBytes(input: StageSessionStopInput): number {
    return this.encryptEnvelope(input).encryptedBytes;
  }

  stage(input: StageSessionStopInput, reservationId?: string): SessionStopSpoolMetadata {
    const { ciphertext, encryptedBytes } = this.encryptEnvelope(input);
    const parsedReservationId = reservationId === undefined
      ? undefined
      : reservationIdSchema.safeParse(reservationId);
    if (
      parsedReservationId !== undefined
      && (!parsedReservationId.success || !this.reservations.has(parsedReservationId.data))
    ) {
      throw new SessionStopSpoolError(
        'RESERVATION_NOT_FOUND',
        'Session stop capacity reservation was not found',
      );
    }
    const consumedReservationId = parsedReservationId?.success
      ? parsedReservationId.data
      : undefined;
    const reservedBytes = consumedReservationId === undefined
      ? undefined
      : this.reservations.get(consumedReservationId);
    if (reservedBytes !== undefined && encryptedBytes > reservedBytes) {
      throw new SessionStopSpoolError(
        'RESERVATION_EXCEEDED',
        'Session stop payload exceeds its reserved byte capacity',
      );
    }
    const entries = this.readEntries();
    if (!this.capacityAllows(entries, 1, encryptedBytes, consumedReservationId)) {
      throw new SessionStopSpoolError('SPOOL_LIMIT_EXCEEDED', 'Session stop spool capacity was reached');
    }

    const now = this.dependencies.now().toISOString();
    const entry: StoredEntry = {
      id: this.dependencies.newId(),
      state: 'pending',
      ready: false,
      ciphertext,
      encryptedBytes,
      attempts: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.dependencies.persistence.writeEntries([...entries, entry]);
    if (consumedReservationId) this.reservations.delete(consumedReservationId);
    return publicMetadata(entry);
  }

  private encryptEnvelope(input: StageSessionStopInput): {
    ciphertext: string;
    encryptedBytes: number;
  } {
    if (!this.dependencies.encryption.isEncryptionAvailable()) {
      throw new SessionStopSpoolError(
        'ENCRYPTION_UNAVAILABLE',
        'OS secure storage is unavailable; session state was not spooled',
      );
    }

    const envelope = encryptedEnvelopeSchema.parse({
      version: 1,
      profileId: input.profileId,
      ownerUserId: input.ownerUserId,
      payload: input.payload,
    });
    const plaintext = JSON.stringify(envelope);
    if (Buffer.byteLength(plaintext, 'utf8') > SESSION_STOP_SPOOL_MAX_BYTES) {
      throw new SessionStopSpoolError('SPOOL_LIMIT_EXCEEDED', 'Session stop payload exceeds the spool byte limit');
    }

    const ciphertext = this.dependencies.encryption.encryptString(plaintext).toString('base64');
    return {
      ciphertext,
      encryptedBytes: Buffer.byteLength(ciphertext, 'utf8'),
    };
  }

  markReady(entryId: string): SessionStopSpoolMetadata | null {
    const now = this.dependencies.now().toISOString();
    let markable = false;
    const updated = this.updateEntry(entryId, (entry) => {
      if (entry.state !== 'pending') return entry;
      markable = true;
      if (entry.ready) return entry;
      return { ...entry, ready: true, updatedAt: now };
    });
    return updated && markable ? publicMetadata(updated) : null;
  }

  hasPendingProfile(profileId: string): boolean {
    const parsedProfileId = profileIdSchema.parse(profileId);
    const credentialOwner = this.dependencies.auth.getCredentialOwnerUserId();
    if (!credentialOwner || !this.dependencies.encryption.isEncryptionAvailable()) return false;
    return this.readEntries().some((entry) => {
      if (entry.state !== 'pending') return false;
      const envelope = this.decryptEntry(entry);
      return envelope?.profileId === parsedProfileId && envelope.ownerUserId === credentialOwner;
    });
  }

  async deliver(entryId: string, accessToken?: string): Promise<SessionStopDeliveryResult> {
    return publicDeliveryResult(await this.runSingleDelivery(entryId, accessToken));
  }

  async drain(accessToken?: string): Promise<SessionStopDrainResult> {
    if (this.drainInFlight) return this.drainInFlight;
    const drain = this.drainPending(accessToken).finally(() => {
      if (this.drainInFlight === drain) this.drainInFlight = null;
    });
    this.drainInFlight = drain;
    return drain;
  }

  async drainProfile(profileId: string, accessToken?: string): Promise<SessionStopDrainResult> {
    const parsedProfileId = profileIdSchema.parse(profileId);
    const credentialOwner = this.dependencies.auth.getCredentialOwnerUserId();
    if (!credentialOwner || !this.dependencies.encryption.isEncryptionAvailable()) {
      return this.emptyDrainResult();
    }

    const flightKey = `${credentialOwner}\u0000${parsedProfileId}`;
    const existing = this.profileDrainInFlight.get(flightKey);
    if (existing) return existing;
    const drain = this.drainPendingProfile(
      parsedProfileId,
      credentialOwner,
      accessToken,
    ).finally(() => {
      if (this.profileDrainInFlight.get(flightKey) === drain) {
        this.profileDrainInFlight.delete(flightKey);
      }
    });
    this.profileDrainInFlight.set(flightKey, drain);
    return drain;
  }

  private readEntries(): StoredEntry[] {
    const value = this.dependencies.persistence.readEntries();
    const parsed = z.array(storedEntrySchema).safeParse(value ?? []);
    if (!parsed.success) {
      throw new SessionStopSpoolError('SPOOL_CORRUPT', 'Session stop spool metadata is invalid');
    }
    return parsed.data;
  }

  private findEntry(entryId: string): StoredEntry | undefined {
    return this.readEntries().find((entry) => entry.id === entryId);
  }

  private decryptEntry(entry: StoredEntry): EncryptedEnvelope | null {
    if (!this.dependencies.encryption.isEncryptionAvailable()) return null;
    try {
      const plaintext = this.dependencies.encryption.decryptString(Buffer.from(entry.ciphertext, 'base64'));
      const parsed = encryptedEnvelopeSchema.safeParse(JSON.parse(plaintext) as unknown);
      if (!parsed.success) return null;
      return parsed.data;
    } catch {
      return null;
    }
  }

  private updateEntry(
    entryId: string,
    update: (entry: StoredEntry) => StoredEntry,
  ): StoredEntry | undefined {
    const entries = this.readEntries();
    const index = entries.findIndex((entry) => entry.id === entryId);
    if (index < 0) return undefined;
    const updated = update(entries[index]);
    entries[index] = updated;
    this.dependencies.persistence.writeEntries(entries);
    return updated;
  }

  private recordFailure(
    entryId: string,
    failure: SessionStopFailureCode,
    status?: number,
    deadLetter = false,
  ): StoredEntry | undefined {
    const now = this.dependencies.now().toISOString();
    return this.updateEntry(entryId, (entry) => ({
      ...entry,
      state: deadLetter ? 'dead-letter' : entry.state,
      attempts: entry.attempts + 1,
      updatedAt: now,
      lastAttemptAt: now,
      lastFailure: failure,
      ...(status === undefined ? { lastHttpStatus: undefined } : { lastHttpStatus: status }),
    }));
  }

  private removeEntry(entryId: string): StoredEntry | undefined {
    const entries = this.readEntries();
    const removed = entries.find((entry) => entry.id === entryId);
    if (!removed) return undefined;
    this.dependencies.persistence.writeEntries(entries.filter((entry) => entry.id !== entryId));
    return removed;
  }

  private runSingleDelivery(entryId: string, accessToken?: string): Promise<InternalDeliveryResult> {
    const existing = this.deliveryInFlight.get(entryId);
    if (existing) return existing;
    const delivery = this.deliverPending(entryId, accessToken).finally(() => {
      if (this.deliveryInFlight.get(entryId) === delivery) this.deliveryInFlight.delete(entryId);
    });
    this.deliveryInFlight.set(entryId, delivery);
    return delivery;
  }

  private envelopeOwnerIsActive(envelope: EncryptedEnvelope): boolean {
    return this.dependencies.auth.getCredentialOwnerUserId() === envelope.ownerUserId;
  }

  private ownerMismatch(entryId: string, attempts: number): InternalDeliveryResult {
    return { entryId, outcome: 'owner-mismatch', attempts };
  }

  private async deliverPending(entryId: string, suppliedAccessToken?: string): Promise<InternalDeliveryResult> {
    const entry = this.findEntry(entryId);
    if (!entry) return { entryId, outcome: 'not-found', attempts: 0 };
    if (entry.state === 'dead-letter') {
      return {
        entryId,
        outcome: 'dead-letter',
        attempts: entry.attempts,
        ...(entry.lastHttpStatus === undefined ? {} : { httpStatus: entry.lastHttpStatus }),
        ...(entry.lastFailure === undefined ? {} : { failure: entry.lastFailure }),
      };
    }
    if (!entry.ready) {
      return { entryId, outcome: 'not-ready', attempts: entry.attempts };
    }

    if (!this.dependencies.encryption.isEncryptionAvailable()) {
      const updated = this.recordFailure(entryId, 'SECURE_STORAGE_UNAVAILABLE');
      return {
        entryId,
        outcome: 'pending',
        attempts: updated?.attempts ?? entry.attempts,
        failure: 'SECURE_STORAGE_UNAVAILABLE',
      };
    }

    const envelope = this.decryptEntry(entry);
    if (!envelope) {
      const updated = this.recordFailure(entryId, 'CORRUPT_PAYLOAD', undefined, true);
      this.dependencies.log.warn('Session stop entry moved to dead letter', {
        entryId,
        failure: 'CORRUPT_PAYLOAD',
      });
      return {
        entryId,
        outcome: 'dead-letter',
        attempts: updated?.attempts ?? entry.attempts,
        failure: 'CORRUPT_PAYLOAD',
      };
    }

    const credentialOwner = this.dependencies.auth.getCredentialOwnerUserId();
    if (!credentialOwner) {
      return {
        entryId,
        outcome: 'pending',
        attempts: entry.attempts,
        failure: 'AUTH_REQUIRED',
      };
    }
    if (credentialOwner !== envelope.ownerUserId) {
      return this.ownerMismatch(entryId, entry.attempts);
    }

    let accessToken = suppliedAccessToken;
    let refreshUsed = false;
    if (!accessToken) {
      if (!this.envelopeOwnerIsActive(envelope)) {
        return this.ownerMismatch(entryId, entry.attempts);
      }
      try {
        const refreshed = await this.dependencies.auth.refresh();
        if (!this.envelopeOwnerIsActive(envelope)) {
          return this.ownerMismatch(entryId, entry.attempts);
        }
        accessToken = refreshed.accessToken;
        refreshUsed = true;
      } catch (error: unknown) {
        if (!this.envelopeOwnerIsActive(envelope)) {
          return this.ownerMismatch(entryId, entry.attempts);
        }
        const status = axiosStatus(error);
        const updated = this.recordFailure(entryId, 'AUTH_REFRESH_FAILED', status);
        this.dependencies.log.warn('Session stop delivery deferred', {
          entryId,
          failure: 'AUTH_REFRESH_FAILED',
          ...(status === undefined ? {} : { status }),
        });
        return {
          entryId,
          outcome: 'pending',
          attempts: updated?.attempts ?? entry.attempts,
          failure: 'AUTH_REFRESH_FAILED',
          ...(status === undefined ? {} : { httpStatus: status }),
        };
      }
    }

    for (let requestAttempt = 0; requestAttempt < DELIVERY_ATTEMPTS; requestAttempt += 1) {
      if (!this.envelopeOwnerIsActive(envelope)) {
        return this.ownerMismatch(entryId, this.findEntry(entryId)?.attempts ?? entry.attempts);
      }
      try {
        await this.dependencies.http.post(
          `${this.dependencies.baseUrl}/profiles/${encodeURIComponent(envelope.profileId)}/stop-session`,
          envelope.payload,
          {
            timeout: SESSION_STOP_REQUEST_TIMEOUT_MS,
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
        const removed = this.removeEntry(entryId);
        this.dependencies.log.info('Session stop entry delivered', { entryId });
        return {
          entryId,
          outcome: 'delivered',
          attempts: removed?.attempts ?? entry.attempts,
          accessToken,
        };
      } catch (error: unknown) {
        if (!this.envelopeOwnerIsActive(envelope)) {
          return this.ownerMismatch(entryId, this.findEntry(entryId)?.attempts ?? entry.attempts);
        }
        const status = axiosStatus(error);

        if (status === 401 && !refreshUsed) {
          this.recordFailure(entryId, 'AUTH_REQUIRED', status);
          if (!this.envelopeOwnerIsActive(envelope)) {
            return this.ownerMismatch(entryId, this.findEntry(entryId)?.attempts ?? entry.attempts);
          }
          try {
            const refreshed = await this.dependencies.auth.refresh();
            if (!this.envelopeOwnerIsActive(envelope)) {
              return this.ownerMismatch(entryId, this.findEntry(entryId)?.attempts ?? entry.attempts);
            }
            accessToken = refreshed.accessToken;
            refreshUsed = true;
            continue;
          } catch (refreshError: unknown) {
            if (!this.envelopeOwnerIsActive(envelope)) {
              return this.ownerMismatch(entryId, this.findEntry(entryId)?.attempts ?? entry.attempts);
            }
            const refreshStatus = axiosStatus(refreshError);
            const updated = this.recordFailure(entryId, 'AUTH_REFRESH_FAILED', refreshStatus);
            this.dependencies.log.warn('Session stop delivery deferred', {
              entryId,
              failure: 'AUTH_REFRESH_FAILED',
              ...(refreshStatus === undefined ? {} : { status: refreshStatus }),
            });
            return {
              entryId,
              outcome: 'pending',
              attempts: updated?.attempts ?? entry.attempts,
              failure: 'AUTH_REFRESH_FAILED',
              ...(refreshStatus === undefined ? {} : { httpStatus: refreshStatus }),
            };
          }
        }

        if (status === 401) {
          const updated = this.recordFailure(entryId, 'AUTH_REQUIRED', status);
          return {
            entryId,
            outcome: 'pending',
            attempts: updated?.attempts ?? entry.attempts,
            failure: 'AUTH_REQUIRED',
            httpStatus: status,
            accessToken,
          };
        }

        if (status !== undefined && isTerminalHttpFailure(status)) {
          const updated = this.recordFailure(entryId, 'HTTP_TERMINAL', status, true);
          this.dependencies.log.warn('Session stop entry moved to dead letter', {
            entryId,
            failure: 'HTTP_TERMINAL',
            status,
          });
          return {
            entryId,
            outcome: 'dead-letter',
            attempts: updated?.attempts ?? entry.attempts,
            failure: 'HTTP_TERMINAL',
            httpStatus: status,
            accessToken,
          };
        }

        const updated = this.recordFailure(entryId, 'HTTP_TRANSIENT', status);
        const canRetry = isTransientHttpFailure(status) && requestAttempt + 1 < DELIVERY_ATTEMPTS;
        if (canRetry) {
          await this.dependencies.delay(RETRY_DELAYS_MS[requestAttempt] ?? RETRY_DELAYS_MS.at(-1) ?? 1_000);
          continue;
        }

        this.dependencies.log.warn('Session stop delivery deferred', {
          entryId,
          failure: 'HTTP_TRANSIENT',
          ...(status === undefined ? {} : { status }),
        });
        return {
          entryId,
          outcome: 'pending',
          attempts: updated?.attempts ?? entry.attempts,
          failure: 'HTTP_TRANSIENT',
          ...(status === undefined ? {} : { httpStatus: status }),
          accessToken,
        };
      }
    }

    const latest = this.findEntry(entryId);
    return {
      entryId,
      outcome: 'pending',
      attempts: latest?.attempts ?? entry.attempts,
      failure: 'HTTP_TRANSIENT',
      accessToken,
    };
  }

  private async drainPending(initialAccessToken?: string): Promise<SessionStopDrainResult> {
    const pendingIds = this.readEntries()
      .filter((entry) => entry.state === 'pending')
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map((entry) => entry.id);

    return this.drainEntries(pendingIds, initialAccessToken);
  }

  private async drainPendingProfile(
    profileId: string,
    ownerUserId: string,
    initialAccessToken?: string,
  ): Promise<SessionStopDrainResult> {
    const pendingIds = this.readEntries()
      .filter((entry) => entry.state === 'pending')
      .map((entry) => ({ entry, envelope: this.decryptEntry(entry) }))
      .filter(({ envelope }) => envelope?.profileId === profileId && envelope.ownerUserId === ownerUserId)
      .sort((left, right) => left.entry.createdAt.localeCompare(right.entry.createdAt))
      .map(({ entry }) => entry.id);
    return this.drainEntries(pendingIds, initialAccessToken);
  }

  private emptyDrainResult(): SessionStopDrainResult {
    return {
      processed: 0,
      delivered: 0,
      pending: 0,
      deadLettered: 0,
      skippedOwner: 0,
    };
  }

  private async drainEntries(
    pendingIds: readonly string[],
    initialAccessToken?: string,
  ): Promise<SessionStopDrainResult> {

    let accessToken = initialAccessToken;
    const result = this.emptyDrainResult();

    for (const entryId of pendingIds) {
      const delivery = await this.runSingleDelivery(entryId, accessToken);
      if (delivery.accessToken) accessToken = delivery.accessToken;
      result.processed += 1;
      if (delivery.outcome === 'delivered') result.delivered += 1;
      if (delivery.outcome === 'pending' || delivery.outcome === 'not-ready') result.pending += 1;
      if (delivery.outcome === 'dead-letter') result.deadLettered += 1;
      if (delivery.outcome === 'owner-mismatch') result.skippedOwner += 1;
    }
    return result;
  }
}

export const sessionStopSpoolService = new SessionStopSpoolService();
