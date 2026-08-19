import axios from 'axios';
import { z } from 'zod';
import { UserRole } from '@shared/constants/enums';
import {
  clearRefreshToken,
  readRefreshCredential,
  saveRefreshCredential,
  type RefreshCredential,
} from '../utils/secure-token.store';

const userSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  username: z.string().min(1),
  role: z.nativeEnum(UserRole),
});

const loginResponseSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  user: userSchema,
});

const refreshResponseSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
});

const AUTH_REQUEST_TIMEOUT_MS = 15_000;
const INVALID_REFRESH_STATUSES = new Set([400, 401, 403]);

function invalidatesRefreshCredential(error: unknown): boolean {
  return axios.isAxiosError(error)
    && error.response !== undefined
    && INVALID_REFRESH_STATUSES.has(error.response.status);
}

function gatewayUrl(): string {
  const value = process.env.VITE_API_GATEWAY_URL || 'http://localhost:4000/api/v1';
  const parsed = new URL(value);
  const loopback = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '::1';
  if (process.env.NODE_ENV === 'production' && parsed.protocol !== 'https:' && !loopback) {
    throw new Error('Production Gateway URL must use HTTPS');
  }
  return parsed.toString().replace(/\/$/, '');
}

export class GatewayAuthService {
  readonly baseUrl = gatewayUrl();
  private refreshInFlight: Promise<{ accessToken: string }> | null = null;

  async login(input: unknown): Promise<{ accessToken: string; user: z.infer<typeof userSchema> }> {
    const credentials = z.object({
      email: z.string().email(),
      password: z.string().min(6).max(1024),
    }).parse(input);
    const response = await axios.post(
      `${this.baseUrl}/auth/login`,
      credentials,
      { timeout: AUTH_REQUEST_TIMEOUT_MS },
    );
    const result = loginResponseSchema.parse(response.data);
    saveRefreshCredential({
      refreshToken: result.refreshToken,
      ownerUserId: result.user.id,
    });
    return { accessToken: result.accessToken, user: result.user };
  }

  getCredentialOwnerUserId(): string | null {
    return readRefreshCredential()?.ownerUserId ?? null;
  }

  private credentialIsCurrent(expected: RefreshCredential): boolean {
    const current = readRefreshCredential();
    return current?.refreshToken === expected.refreshToken
      && current.ownerUserId === expected.ownerUserId;
  }

  private clearCredentialIfCurrent(expected: RefreshCredential): void {
    if (this.credentialIsCurrent(expected)) clearRefreshToken();
  }

  async refresh(): Promise<{ accessToken: string }> {
    if (this.refreshInFlight) return this.refreshInFlight;
    this.refreshInFlight = this.rotateRefreshToken().finally(() => {
      this.refreshInFlight = null;
    });
    return this.refreshInFlight;
  }

  private async rotateRefreshToken(): Promise<{ accessToken: string }> {
    const credential = readRefreshCredential();
    if (!credential) throw new Error('No owner-bound refresh credential is available');
    try {
      const response = await axios.post(
        `${this.baseUrl}/auth/refresh`,
        { refreshToken: credential.refreshToken },
        { timeout: AUTH_REQUEST_TIMEOUT_MS },
      );
      const result = refreshResponseSchema.parse(response.data);
      if (!this.credentialIsCurrent(credential)) {
        throw new Error('Refresh credential changed while the request was in flight');
      }
      saveRefreshCredential({
        refreshToken: result.refreshToken,
        ownerUserId: credential.ownerUserId,
      });
      return { accessToken: result.accessToken };
    } catch (error: unknown) {
      if (invalidatesRefreshCredential(error)) this.clearCredentialIfCurrent(credential);
      throw error;
    }
  }

  async logout(): Promise<void> {
    const credential = readRefreshCredential();
    if (!credential) return;

    // Invalidate locally before awaiting the network so an older in-flight
    // refresh cannot recreate the credential after logout.
    this.clearCredentialIfCurrent(credential);
    try {
      await axios.post(
        `${this.baseUrl}/auth/logout`,
        { refreshToken: credential.refreshToken },
        { timeout: AUTH_REQUEST_TIMEOUT_MS },
      );
    } catch {
      // Local logout remains authoritative when the Gateway is unavailable.
    }
  }
}

export const gatewayAuthService = new GatewayAuthService();
