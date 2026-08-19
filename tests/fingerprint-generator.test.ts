import { describe, it, expect } from 'vitest';
import { FingerprintGeneratorUtil } from '../src/backend/utils/fingerprint-generator';

describe('Local Fingerprint Generator Utility', () => {
  it('should generate a valid realistic Windows fingerprint', () => {
    const fp = FingerprintGeneratorUtil.generate('win', 'vi-VN');

    expect(fp.os).toBe('win');
    expect(fp.userAgent).toContain('Windows NT 10.0');
    expect(fp.language).toBe('vi-VN');
    expect(fp.timezone).toBe('Asia/Ho_Chi_Minh');
    expect(fp.webglVendor).toBeDefined();
    expect(fp.webglRenderer).toBeDefined();
    expect(fp.resolution).toMatch(/^\d+x\d+$/);
    expect(Number.isInteger(fp.hardwareConcurrency)).toBe(true);
    expect(fp.hardwareConcurrency).toBeGreaterThanOrEqual(2);
    expect(fp.hardwareConcurrency).toBeLessThanOrEqual(64);
  });

  it('should generate a valid realistic macOS fingerprint', () => {
    const fp = FingerprintGeneratorUtil.generate('mac', 'en-US');

    expect(fp.os).toBe('mac');
    expect(fp.userAgent).toContain('Macintosh');
    expect(fp.timezone).toBe('America/New_York');
    expect(fp.webglVendor).toBeTruthy();
    expect(fp.webglRenderer).toBeTruthy();
  });

  it.each([
    ['android-cloud', 'Android'],
    ['ios', 'iPhone'],
  ] as const)('preserves the %s OpenAPI OS while generating a mobile fingerprint', (os, marker) => {
    const fp = FingerprintGeneratorUtil.generate(os, 'en-US');

    expect(fp.os).toBe(os);
    expect(fp.userAgent).toContain(marker);
  });
});
