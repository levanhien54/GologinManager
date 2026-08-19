import { describe, it, expect } from 'vitest';
import { profileListQuerySchema, batchReFingerprintSchema, batchFreezeSchema } from '../src/shared/schemas/profile.schema';

describe('Profile List Pagination Schema Validation', () => {
  describe('profileListQuerySchema', () => {
    it('applies bounded defaults for page and limit', () => {
      const result = profileListQuerySchema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.page).toBe(1);
        expect(result.data.limit).toBe(50);
      }
    });

    it('accepts valid page and limit within bounds', () => {
      const result = profileListQuerySchema.safeParse({ page: '10', limit: '100' });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.page).toBe(10);
        expect(result.data.limit).toBe(100);
      }
    });

    it('rejects limit exceeding max of 200', () => {
      const result = profileListQuerySchema.safeParse({ page: '1', limit: '201' });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some(issue => issue.path.includes('limit'))).toBe(true);
      }
    });

    it('rejects page less than 1', () => {
      const result = profileListQuerySchema.safeParse({ page: '0', limit: '50' });
      expect(result.success).toBe(false);
    });

    it('rejects page exceeding max of 1,000,000', () => {
      const result = profileListQuerySchema.safeParse({ page: '1000001', limit: '50' });
      expect(result.success).toBe(false);
    });

    it('rejects non-numeric page and limit', () => {
      const result = profileListQuerySchema.safeParse({ page: 'abc', limit: 'def' });
      expect(result.success).toBe(false);
    });

    it('rejects negative page and limit', () => {
      const result = profileListQuerySchema.safeParse({ page: '-1', limit: '-10' });
      expect(result.success).toBe(false);
    });

    it('preserves existing filter fields (status, tag, search, groupId)', () => {
      const result = profileListQuerySchema.safeParse({
        status: 'ACTIVE',
        tag: 'important',
        search: 'test profile',
        groupId: 'group-123',
        page: '2',
        limit: '25',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.status).toBe('ACTIVE');
        expect(result.data.tag).toBe('important');
        expect(result.data.search).toBe('test profile');
        expect(result.data.groupId).toBe('group-123');
        expect(result.data.page).toBe(2);
        expect(result.data.limit).toBe(25);
      }
    });

    it('rejects extra fields due to strict mode', () => {
      const result = profileListQuerySchema.safeParse({
        page: '1',
        limit: '50',
        extraField: 'not allowed',
      });
      expect(result.success).toBe(false);
    });

    it('accepts valid status enum values', () => {
      const statuses = ['ACTIVE', 'LOCKED', 'INACTIVE', 'ERROR'];
      for (const status of statuses) {
        const result = profileListQuerySchema.safeParse({ status });
        expect(result.success).toBe(true);
      }
    });

    it('rejects invalid status enum value', () => {
      const result = profileListQuerySchema.safeParse({ status: 'INVALID_STATUS' });
      expect(result.success).toBe(false);
    });

    it('trims and validates tag length constraints', () => {
      const result = profileListQuerySchema.safeParse({ tag: '  validTag  ' });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.tag).toBe('validTag');
      }

      const tooLong = 'a'.repeat(101);
      const resultLong = profileListQuerySchema.safeParse({ tag: tooLong });
      expect(resultLong.success).toBe(false);
    });

    it('trims and validates search length constraints', () => {
      const result = profileListQuerySchema.safeParse({ search: '  search term  ' });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.search).toBe('search term');
      }

      const tooLong = 'a'.repeat(201);
      const resultLong = profileListQuerySchema.safeParse({ search: tooLong });
      expect(resultLong.success).toBe(false);
    });
  });

  describe('batchReFingerprintSchema', () => {
    it('validates batch re-fingerprint with profileIds array and os', () => {
      const result = batchReFingerprintSchema.safeParse({
        profileIds: ['prof-1', 'prof-2', 'prof-3'],
        os: 'win',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.profileIds).toHaveLength(3);
        expect(result.data.os).toBe('win');
      }
    });

    it('applies default os to win when not provided', () => {
      const result = batchReFingerprintSchema.safeParse({
        profileIds: ['prof-1'],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.os).toBe('win');
      }
    });

    it('rejects empty profileIds array', () => {
      const result = batchReFingerprintSchema.safeParse({
        profileIds: [],
        os: 'win',
      });
      expect(result.success).toBe(false);
    });

    it('rejects profileIds array exceeding max of 500', () => {
      const largeArray = Array.from({ length: 501 }, (_, i) => `prof-${i}`);
      const result = batchReFingerprintSchema.safeParse({
        profileIds: largeArray,
        os: 'win',
      });
      expect(result.success).toBe(false);
    });

    it('validates all supported os enum values', () => {
      const osValues = ['win', 'mac', 'lin', 'android'];
      for (const os of osValues) {
        const result = batchReFingerprintSchema.safeParse({
          profileIds: ['prof-1'],
          os,
        });
        expect(result.success).toBe(true);
      }
    });
  });

  describe('batchFreezeSchema', () => {
    it('validates batch freeze with profileIds and freeze flag', () => {
      const result = batchFreezeSchema.safeParse({
        profileIds: ['prof-1', 'prof-2'],
        freeze: true,
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.profileIds).toHaveLength(2);
        expect(result.data.freeze).toBe(true);
      }
    });

    it('applies default freeze to true when not provided', () => {
      const result = batchFreezeSchema.safeParse({
        profileIds: ['prof-1'],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.freeze).toBe(true);
      }
    });

    it('accepts freeze: false for unfreeze operation', () => {
      const result = batchFreezeSchema.safeParse({
        profileIds: ['prof-1'],
        freeze: false,
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.freeze).toBe(false);
      }
    });

    it('rejects empty profileIds array', () => {
      const result = batchFreezeSchema.safeParse({
        profileIds: [],
        freeze: true,
      });
      expect(result.success).toBe(false);
    });

    it('rejects profileIds array exceeding max of 500', () => {
      const largeArray = Array.from({ length: 501 }, (_, i) => `prof-${i}`);
      const result = batchFreezeSchema.safeParse({
        profileIds: largeArray,
        freeze: true,
      });
      expect(result.success).toBe(false);
    });

    it('rejects extra fields due to strict mode', () => {
      const result = batchFreezeSchema.safeParse({
        profileIds: ['prof-1'],
        freeze: true,
        extraField: 'not allowed',
      });
      expect(result.success).toBe(false);
    });
  });
});
