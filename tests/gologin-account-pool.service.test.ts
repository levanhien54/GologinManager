import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GologinAccountStatus } from '@prisma/client';
import { GologinAccountPoolService } from '../src/backend/services/gologin-account-pool.service';
import { encryptSecret, decryptSecret } from '../src/backend/utils/crypto';

describe('GologinAccountPoolService', () => {
  let service: GologinAccountPoolService;
  let mockPrisma: any;

  beforeEach(() => {
    process.env.DATA_ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.GOLOGIN_MASTER_API_KEY = 'test_env_fallback_key_123456789';

    mockPrisma = {
      gologinMasterAccount: {
        findMany: vi.fn(),
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
        delete: vi.fn(),
      },
      profile: {
        count: vi.fn(),
      },
    };

    service = new GologinAccountPoolService(mockPrisma as any);
  });

  describe('listAccounts', () => {
    it('masks the API keys and returns accurate metadata', async () => {
      const encryptedKey = encryptSecret('gl_secret_api_key_abcdef123456');
      mockPrisma.gologinMasterAccount.findMany.mockResolvedValue([
        {
          id: 'acc-1',
          name: 'Master Account 1',
          email: 'acc1@gologin.com',
          encryptedApiKey: encryptedKey,
          status: GologinAccountStatus.HEALTHY,
          isActive: true,
          maxProfilesQuota: 1000,
          dailyLaunchCount: 15,
          lastUsedAt: new Date(),
          rateLimitResetAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          _count: { profiles: 250 },
        },
      ]);

      const result = await service.listAccounts();
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('Master Account 1');
      expect(result[0].currentProfileCount).toBe(250);
      expect(result[0].maskedApiKey).toBe('gl_s...3456');
    });
  });

  describe('createAccount', () => {
    it('encrypts API key using AES-256-GCM before persisting', async () => {
      mockPrisma.gologinMasterAccount.create.mockImplementation(({ data }: any) => {
        expect(data.name).toBe('New Account');
        expect(data.email).toBe('new@gologin.com');
        expect(data.encryptedApiKey).not.toBe('raw_api_key_12345');
        // Test that key can be decrypted back
        const decrypted = decryptSecret(data.encryptedApiKey);
        expect(decrypted).toBe('raw_api_key_12345');
        return { id: 'acc-created', ...data };
      });

      const res = await service.createAccount({
        name: 'New Account',
        email: 'new@gologin.com',
        apiKey: 'raw_api_key_12345',
        maxProfilesQuota: 500,
      });

      expect(res.id).toBe('acc-created');
    });
  });

  describe('acquireActiveAccount', () => {
    it('falls back to environment master API key when database has no accounts', async () => {
      mockPrisma.gologinMasterAccount.updateMany.mockResolvedValue({ count: 0 });
      mockPrisma.gologinMasterAccount.findMany.mockResolvedValue([]);

      const acquired = await service.acquireActiveAccount();
      expect(acquired.id).toBe('ENV_FALLBACK');
      expect(acquired.apiKey).toBe('test_env_fallback_key_123456789');
    });

    it('selects the least-loaded account with LEAST_LOADED strategy', async () => {
      const key1 = encryptSecret('key_account_1');
      const key2 = encryptSecret('key_account_2');

      mockPrisma.gologinMasterAccount.updateMany.mockResolvedValue({ count: 0 });
      mockPrisma.gologinMasterAccount.findMany.mockResolvedValue([
        {
          id: 'acc-heavy',
          name: 'Heavy Load Account',
          email: 'heavy@gologin.com',
          encryptedApiKey: key1,
          status: GologinAccountStatus.HEALTHY,
          isActive: true,
          maxProfilesQuota: 1000,
          _count: { profiles: 900 }, // 90% load
        },
        {
          id: 'acc-light',
          name: 'Light Load Account',
          email: 'light@gologin.com',
          encryptedApiKey: key2,
          status: GologinAccountStatus.HEALTHY,
          isActive: true,
          maxProfilesQuota: 1000,
          _count: { profiles: 100 }, // 10% load
        },
      ]);
      mockPrisma.gologinMasterAccount.update.mockResolvedValue({});

      const acquired = await service.acquireActiveAccount('LEAST_LOADED');
      expect(acquired.id).toBe('acc-light');
      expect(acquired.apiKey).toBe('key_account_2');
    });

    it('selects the oldest-used account with ROUND_ROBIN strategy', async () => {
      const key1 = encryptSecret('key_account_1');
      const key2 = encryptSecret('key_account_2');

      mockPrisma.gologinMasterAccount.updateMany.mockResolvedValue({ count: 0 });
      mockPrisma.gologinMasterAccount.findMany.mockResolvedValue([
        {
          id: 'acc-recent',
          name: 'Recently Used',
          email: 'recent@gologin.com',
          encryptedApiKey: key1,
          status: GologinAccountStatus.HEALTHY,
          isActive: true,
          maxProfilesQuota: 1000,
          lastUsedAt: new Date(Date.now() - 10000), // 10s ago
          _count: { profiles: 10 },
        },
        {
          id: 'acc-oldest',
          name: 'Oldest Used',
          email: 'oldest@gologin.com',
          encryptedApiKey: key2,
          status: GologinAccountStatus.HEALTHY,
          isActive: true,
          maxProfilesQuota: 1000,
          lastUsedAt: new Date(Date.now() - 3600000), // 1 hour ago
          _count: { profiles: 10 },
        },
      ]);
      mockPrisma.gologinMasterAccount.update.mockResolvedValue({});

      const acquired = await service.acquireActiveAccount('ROUND_ROBIN');
      expect(acquired.id).toBe('acc-oldest');
      expect(acquired.apiKey).toBe('key_account_2');
    });
  });

  describe('reportRateLimit', () => {
    it('sets status to RATE_LIMITED and stores backoff reset timestamp', async () => {
      mockPrisma.gologinMasterAccount.update.mockResolvedValue({});

      await service.reportRateLimit('acc-target', 15);

      expect(mockPrisma.gologinMasterAccount.update).toHaveBeenCalledWith({
        where: { id: 'acc-target' },
        data: expect.objectContaining({
          status: GologinAccountStatus.RATE_LIMITED,
          rateLimitResetAt: expect.any(Date),
        }),
      });
    });
  });
});
