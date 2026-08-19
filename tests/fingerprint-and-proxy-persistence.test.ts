import { describe, it, expect } from 'vitest';
import { sanitizeLaunchPayload } from '../src/backend/services/payload-sanitizer.service';
import { FingerprintGeneratorUtil } from '../src/backend/utils/fingerprint-generator';
import { encryptSecret } from '../src/backend/utils/crypto';
import type { Profile, Proxy } from '@prisma/client';

describe('Kiểm tra Tính Cố Định & Bất Biến của Fingerprint và Proxy qua nhiều Phiên (Persistence & Invariance Test)', () => {
  const generated = FingerprintGeneratorUtil.generate('win', 'vi-VN');

  const fixedProxy: Proxy = {
    id: 'proxy-fixed-999',
    host: '103.145.2.88',
    port: 9050,
    protocol: 'SOCKS5',
    username: 'resident_user',
    password: encryptSecret('resident_secret_pwd'),
    status: 'ACTIVE',
    country: 'VN',
    city: 'Hanoi',
    provider: 'VN Resident Dedicated Proxy',
    latencyMs: null,
    lastCheckAt: null,
    failCount: 0,
    successCount: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const fixedProfile: Profile = {
    id: 'profile-fixed-888',
    gologinId: 'gl-prof-888',
    name: 'TikTok US Account #01',
    status: 'ACTIVE',
    userAgent: generated.userAgent,
    screenResolution: generated.resolution,
    webglVendor: generated.webglVendor,
    webglRenderer: generated.webglRenderer,
    language: generated.language,
    timezone: 'Asia/Ho_Chi_Minh',
    fingerprintRaw: generated.fingerprintRaw,
    proxyId: fixedProxy.id,
    gologinAccountId: null,
    cachedCookies: [{ name: 'sessionid', value: 'sess_123', domain: '.tiktok.com' }],
    cachedLocalStorage: { 'https://www.tiktok.com': { user_id: '12345678' } },
    createdAt: new Date(),
    updatedAt: new Date(),
  } as unknown as Profile;

  it('đảm bảo 100 phiên liên tiếp đều nhận được cùng 1 Fingerprint và Proxy giống nhau tuyệt đối', () => {
    const sessionPayloads = [];

    // Giả lập 100 phiên mở profile liên tiếp
    for (let sessionIndex = 1; sessionIndex <= 100; sessionIndex++) {
      const sessionId = `session-uuid-${sessionIndex}`;
      const payload = sanitizeLaunchPayload(fixedProfile, fixedProxy, sessionId);
      sessionPayloads.push(payload);
    }

    // Lấy payload phiên đầu tiên làm mốc chuẩn
    const baseline = sessionPayloads[0];

    // Kiểm tra tất cả 99 phiên còn lại
    for (let i = 1; i < sessionPayloads.length; i++) {
      const current = sessionPayloads[i];

      // 1. Kiểm tra Fingerprint & User-Agent không bị đổi
      expect(current.browserArgs.userAgent).toBe(baseline.browserArgs.userAgent);
      expect(current.browserArgs.webglVendor).toBe(baseline.browserArgs.webglVendor);
      expect(current.browserArgs.webglRenderer).toBe(baseline.browserArgs.webglRenderer);
      expect(current.browserArgs.windowSize).toEqual(baseline.browserArgs.windowSize);
      expect(current.browserArgs.timezone).toBe(baseline.browserArgs.timezone);
      expect(current.browserArgs.locale).toBe(baseline.browserArgs.locale);
      expect(current.browserArgs.fingerprint).toEqual(baseline.browserArgs.fingerprint);

      // 2. Kiểm tra Proxy không bị đổi
      expect(current.proxyConfig.mode).toBe(baseline.proxyConfig.mode);
      expect(current.proxyConfig.serverUrl).toBe(baseline.proxyConfig.serverUrl);
      expect(current.proxyConfig.serverUrl).toBe('socks5://103.145.2.88:9050');
    }
  });

  it('Fingerprint và Proxy chỉ thay đổi KHI VÀ CHỈ KHI Admin chủ động cấu hình lại', () => {
    // 1. Phiên bình thường -> Cố định
    const normalPayload = sanitizeLaunchPayload(fixedProfile, fixedProxy, 'sess-normal');
    expect(normalPayload.browserArgs.userAgent).toBe(fixedProfile.userAgent);
    expect(normalPayload.proxyConfig.serverUrl).toBe('socks5://103.145.2.88:9050');

    // 2. Khi Admin gán Proxy mới -> Payload mới cập nhật theo Proxy mới
    const newProxy: Proxy = {
      ...fixedProxy,
      id: 'proxy-new-555',
      host: '45.12.33.10',
      port: 8080,
      protocol: 'HTTP',
    };
    const updatedProxyPayload = sanitizeLaunchPayload(fixedProfile, newProxy, 'sess-updated-proxy');
    expect(updatedProxyPayload.proxyConfig.serverUrl).toBe('http://45.12.33.10:8080');
    // Fingerprint vẫn giữ nguyên
    expect(updatedProxyPayload.browserArgs.userAgent).toBe(fixedProfile.userAgent);
  });
});
