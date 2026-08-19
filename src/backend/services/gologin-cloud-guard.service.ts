import { createHash, randomUUID } from 'node:crypto';
import {
  GologinCloudRequestOutcome,
  gologinCloudGuardRepository,
  type GologinCloudGuardRepository,
} from '../repositories/gologin-cloud-guard.repository';

type Clock = () => Date;
type Wait = (delayMs: number) => Promise<void>;

export interface GologinCloudReservation {
  tokenHash: string;
  reservationId: string;
  reservedAt: Date;
}

export interface GologinCloudRequestGuard {
  reserve(token: string): Promise<GologinCloudReservation>;
  complete(
    reservation: GologinCloudReservation,
    outcome: GologinCloudRequestOutcome,
  ): Promise<void>;
}

export class GologinCloudTokenInvalidatedError extends Error {
  constructor() {
    super('The configured GoLogin master API token was invalidated by a rate-limit response');
    this.name = 'GologinCloudTokenInvalidatedError';
  }
}

export function hashGologinCloudToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function wait(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

/**
 * Coordinates the repository protocol without retaining or persisting the
 * plaintext master token. A reservation is not reusable until its outcome has
 * been durably completed.
 */
export class DistributedGologinCloudGuard implements GologinCloudRequestGuard {
  private readonly locallyInvalidatedTokenHashes = new Set<string>();

  constructor(
    private readonly repository: GologinCloudGuardRepository = gologinCloudGuardRepository,
    private readonly clock: Clock = () => new Date(),
    private readonly sleep: Wait = wait,
  ) {}

  async reserve(token: string): Promise<GologinCloudReservation> {
    const tokenHash = hashGologinCloudToken(token);
    if (this.locallyInvalidatedTokenHashes.has(tokenHash)) {
      throw new GologinCloudTokenInvalidatedError();
    }

    const reservationId = randomUUID();
    while (true) {
      const outcome = await this.repository.tryReserve({
        tokenHash,
        reservationId,
        now: this.clock(),
      });
      if (outcome.status === 'reserved') {
        return { tokenHash, reservationId, reservedAt: outcome.reservedAt };
      }
      if (outcome.status === 'invalidated') {
        this.locallyInvalidatedTokenHashes.add(tokenHash);
        throw new GologinCloudTokenInvalidatedError();
      }

      const delayMs = Math.max(1, outcome.retryAt.getTime() - this.clock().getTime());
      await this.sleep(delayMs);
    }
  }

  async complete(
    reservation: GologinCloudReservation,
    outcome: GologinCloudRequestOutcome,
  ): Promise<void> {
    if (outcome === GologinCloudRequestOutcome.TOKEN_INVALIDATED) {
      this.locallyInvalidatedTokenHashes.add(reservation.tokenHash);
    }
    await this.repository.complete({
      tokenHash: reservation.tokenHash,
      reservationId: reservation.reservationId,
      outcome,
      now: this.clock(),
    });
  }
}

export const gologinCloudRequestGuard = new DistributedGologinCloudGuard();
