import { describe, it, expect } from 'vitest';
import {
  LaunchPayloadValidationError,
  sanitizeLaunchPayload,
} from '../src/backend/services/payload-sanitizer.service';
import { encryptSecret } from '../src/backend/utils/crypto';
import { FingerprintGeneratorUtil } from '../src/backend/utils/fingerprint-generator';

describe('Payload Sanitizer Service', () => {
  it('should clean and produce a valid CleanLaunchPayload', () => {
    const generated = FingerprintGeneratorUtil.generate('win', 'vi-VN');
    const mockProfile = {
      id: 'prof_123',
      gologinId: 'cloud_123',
      name: 'FB Ads Scale Profile',
      userAgent: generated.userAgent,
      screenResolution: generated.resolution,
      language: generated.language,
      timezone: 'Asia/Ho_Chi_Minh',
      webglVendor: generated.webglVendor,
      webglRenderer: generated.webglRenderer,
      fingerprintRaw: generated.fingerprintRaw,
      cachedCookies: [
        { name: 'c_user', value: '1000892182', domain: '.facebook.com', path: '/' },
      ],
    };

    const mockProxy = {
      host: '103.152.112.25',
      port: 8080,
      protocol: 'HTTP',
      status: 'ACTIVE',
      username: 'proxyuser',
      password: encryptSecret('proxypass123'),
    };

    const payload = sanitizeLaunchPayload(mockProfile, mockProxy, 'ses_test_01');

    expect(payload.sessionId).toBe('ses_test_01');
    expect(payload.profileId).toBe('prof_123');
    expect(payload.gologinProfileId).toBe('cloud_123');
    expect(payload.name).toBe('FB Ads Scale Profile');
    expect(payload.browserArgs.userAgent).toBe(generated.fingerprintRaw.navigator.userAgent);
    expect(payload.browserArgs.locale).toBe(generated.fingerprintRaw.navigator.language);
    expect(payload.browserArgs.webglVendor).toBe(generated.fingerprintRaw.videoCard.vendor);
    expect(payload.browserArgs.webglRenderer).toBe(generated.fingerprintRaw.videoCard.renderer);
    expect(payload.browserArgs.fingerprint).toEqual(generated.fingerprintRaw);

    // Check Proxy Decryption & Config
    expect(payload.proxyConfig.mode).toBe('http');
    expect(payload.proxyConfig.serverUrl).toBe('http://103.152.112.25:8080');
    expect(payload.proxyConfig.auth?.username).toBe('proxyuser');
    expect(payload.proxyConfig.auth?.password).toBe('proxypass123');

    // Check Cookies Sanitization
    expect(payload.cookies).toHaveLength(1);
    expect(payload.cookies[0].name).toBe('c_user');

    // Check Anti-Detection Extra Flags
    expect(payload.browserArgs.extraFlags).toContain('--disable-blink-features=AutomationControlled');
    expect(payload.browserArgs.extraFlags).toContain('--webrtc-ip-handling-policy=disable_non_proxied_udp');
  });

  it('should fallback to direct mode when proxy is null', () => {
    const generated = FingerprintGeneratorUtil.generate('win', 'vi-VN');
    const mockProfile = {
      id: 'prof_direct',
      gologinId: 'cloud_direct',
      name: 'Direct Profile',
      userAgent: generated.userAgent,
      screenResolution: generated.resolution,
      language: generated.language,
      timezone: 'Asia/Ho_Chi_Minh',
      webglVendor: generated.webglVendor,
      webglRenderer: generated.webglRenderer,
      fingerprintRaw: generated.fingerprintRaw,
    };

    const payload = sanitizeLaunchPayload(mockProfile, null, 'ses_direct');
    expect(payload.proxyConfig.mode).toBe('direct');
  });

  it('fails closed instead of leaking direct traffic through an unhealthy assigned proxy', () => {
    const generated = FingerprintGeneratorUtil.generate('win', 'vi-VN');
    const profile = {
      id: 'prof_proxy_fail',
      gologinId: 'cloud_proxy_fail',
      name: 'Proxy failure profile',
      timezone: 'Asia/Ho_Chi_Minh',
      fingerprintRaw: generated.fingerprintRaw,
    };

    expect(() => sanitizeLaunchPayload(profile, {
      host: '203.0.113.10',
      port: 8080,
      protocol: 'HTTP',
      status: 'DEAD',
    }, 'ses_proxy_fail')).toThrowError(LaunchPayloadValidationError);
  });

  it('rejects plaintext proxy passwords instead of dropping authentication', () => {
    const generated = FingerprintGeneratorUtil.generate('win', 'vi-VN');
    const profile = {
      id: 'prof_bad_proxy_secret',
      gologinId: 'cloud_bad_proxy_secret',
      name: 'Invalid proxy secret profile',
      timezone: 'Asia/Ho_Chi_Minh',
      userAgent: generated.userAgent,
      screenResolution: generated.resolution,
      language: generated.language,
      webglVendor: generated.webglVendor,
      webglRenderer: generated.webglRenderer,
      fingerprintRaw: generated.fingerprintRaw,
    };

    expect(() => sanitizeLaunchPayload(profile, {
      host: '203.0.113.20',
      port: 8080,
      protocol: 'HTTP',
      status: 'ACTIVE',
      username: 'proxy-user',
      password: 'plaintext-password',
    }, 'ses_bad_proxy_secret')).toThrowError('Assigned proxy credentials could not be decrypted');
  });

  it('rejects profiles whose full fingerprint is unavailable', () => {
    expect(() => sanitizeLaunchPayload({
      id: 'prof_no_fingerprint',
      gologinId: 'cloud_no_fingerprint',
      name: 'Incomplete profile',
      timezone: 'Asia/Ho_Chi_Minh',
    }, null, 'ses_incomplete')).toThrowError(LaunchPayloadValidationError);
  });

  it.each([
    {
      field: 'screen.devicePixelRatio',
      mutate: (generated: ReturnType<typeof FingerprintGeneratorUtil.generate>) => ({
        ...generated.fingerprintRaw,
        screen: { ...generated.fingerprintRaw.screen, devicePixelRatio: undefined },
      }),
    },
    {
      field: 'navigator.userAgentData',
      mutate: (generated: ReturnType<typeof FingerprintGeneratorUtil.generate>) => ({
        ...generated.fingerprintRaw,
        navigator: { ...generated.fingerprintRaw.navigator, userAgentData: undefined },
      }),
    },
    {
      field: 'navigator.extraProperties',
      mutate: (generated: ReturnType<typeof FingerprintGeneratorUtil.generate>) => ({
        ...generated.fingerprintRaw,
        navigator: { ...generated.fingerprintRaw.navigator, extraProperties: undefined },
      }),
    },
    {
      field: 'audioCodecs',
      mutate: (generated: ReturnType<typeof FingerprintGeneratorUtil.generate>) => ({
        ...generated.fingerprintRaw,
        audioCodecs: undefined,
      }),
    },
    {
      field: 'pluginsData',
      mutate: (generated: ReturnType<typeof FingerprintGeneratorUtil.generate>) => ({
        ...generated.fingerprintRaw,
        pluginsData: undefined,
      }),
    },
    {
      field: 'videoCard',
      mutate: (generated: ReturnType<typeof FingerprintGeneratorUtil.generate>) => ({
        ...generated.fingerprintRaw,
        videoCard: undefined,
      }),
    },
    {
      field: 'multimediaDevices',
      mutate: (generated: ReturnType<typeof FingerprintGeneratorUtil.generate>) => ({
        ...generated.fingerprintRaw,
        multimediaDevices: undefined,
      }),
    },
    {
      field: 'fonts',
      mutate: (generated: ReturnType<typeof FingerprintGeneratorUtil.generate>) => ({
        ...generated.fingerprintRaw,
        fonts: undefined,
      }),
    },
    {
      field: 'mockWebRTC',
      mutate: (generated: ReturnType<typeof FingerprintGeneratorUtil.generate>) => ({
        ...generated.fingerprintRaw,
        mockWebRTC: undefined,
      }),
    },
  ])('rejects an incomplete raw fingerprint missing $field', ({ mutate }) => {
    const generated = FingerprintGeneratorUtil.generate('win', 'vi-VN');
    expect(() => sanitizeLaunchPayload({
      id: 'prof_incomplete_raw',
      gologinId: 'cloud_incomplete_raw',
      name: 'Incomplete raw fingerprint',
      timezone: generated.timezone,
      fingerprintRaw: mutate(generated),
    }, null, 'ses_incomplete_raw')).toThrowError(
      'Profile does not contain a complete launch fingerprint',
    );
  });

  it.each([
    { field: 'userAgent', conflictingValue: 'Mozilla/5.0 conflicting-agent' },
    { field: 'screenResolution', conflictingValue: '800x600' },
    { field: 'language', conflictingValue: 'en-US' },
    { field: 'webglVendor', conflictingValue: 'Conflicting vendor' },
    { field: 'webglRenderer', conflictingValue: 'Conflicting renderer' },
  ] as const)('rejects normalized $field that conflicts with fingerprintRaw', ({ field, conflictingValue }) => {
    const generated = FingerprintGeneratorUtil.generate('win', 'vi-VN');
    const profile = {
      id: 'prof_conflict',
      gologinId: 'cloud_conflict',
      name: 'Conflicting fingerprint metadata',
      userAgent: generated.userAgent,
      screenResolution: generated.resolution,
      language: generated.language,
      timezone: generated.timezone,
      webglVendor: generated.webglVendor,
      webglRenderer: generated.webglRenderer,
      fingerprintRaw: generated.fingerprintRaw,
      [field]: conflictingValue,
    };

    expect(() => sanitizeLaunchPayload(profile, null, 'ses_conflict')).toThrowError(
      'conflicts with canonical fingerprint',
    );
  });

  it('rejects corrupt persisted cookie state instead of launching with partial state', () => {
    const generated = FingerprintGeneratorUtil.generate('win', 'vi-VN');
    expect(() => sanitizeLaunchPayload({
      id: 'prof_bad_cookies',
      gologinId: 'cloud_bad_cookies',
      name: 'Corrupt cookie profile',
      timezone: 'Asia/Ho_Chi_Minh',
      fingerprintRaw: generated.fingerprintRaw,
      cachedCookies: [{ name: '', value: 'invalid_cookie' }],
    }, null, 'ses_bad_cookies')).toThrowError(LaunchPayloadValidationError);
  });
});
