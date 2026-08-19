import { FingerprintGenerator, type Fingerprint } from 'fingerprint-generator';
import type { Device, OperatingSystem } from 'header-generator';

export type ProfileOperatingSystem =
  | 'win'
  | 'mac'
  | 'lin'
  | 'android'
  | 'android-cloud'
  | 'ios';

export interface GeneratedFingerprint {
  os: ProfileOperatingSystem;
  userAgent: string;
  resolution: string;
  language: string;
  timezone: string;
  webglVendor: string;
  webglRenderer: string;
  hardwareConcurrency: number;
  deviceMemory: number;
  fingerprintRaw: Fingerprint;
}

const operatingSystems: Record<ProfileOperatingSystem, OperatingSystem> = {
  win: 'windows',
  mac: 'macos',
  lin: 'linux',
  android: 'android',
  'android-cloud': 'android',
  ios: 'ios',
};

const generator = new FingerprintGenerator();

export class FingerprintGeneratorUtil {
  static generate(os: ProfileOperatingSystem = 'win', language = 'vi-VN'): GeneratedFingerprint {
    const mobile = os === 'android' || os === 'android-cloud' || os === 'ios';
    const device: Device = mobile ? 'mobile' : 'desktop';
    const { fingerprint } = generator.getFingerprint({
      browsers: [{ name: 'chrome', minVersion: 120 }],
      operatingSystems: [operatingSystems[os]],
      devices: [device],
      locales: [language],
      screen: {
        minWidth: mobile ? 360 : 1366,
        maxWidth: mobile ? 1440 : 2560,
        minHeight: mobile ? 640 : 768,
        maxHeight: mobile ? 2560 : 1440,
      },
      mockWebRTC: true,
    });

    return {
      os,
      userAgent: fingerprint.navigator.userAgent,
      resolution: `${fingerprint.screen.width}x${fingerprint.screen.height}`,
      language: fingerprint.navigator.language || language,
      timezone: language.startsWith('vi') ? 'Asia/Ho_Chi_Minh' : 'America/New_York',
      webglVendor: fingerprint.videoCard.vendor,
      webglRenderer: fingerprint.videoCard.renderer,
      hardwareConcurrency: fingerprint.navigator.hardwareConcurrency,
      deviceMemory: fingerprint.navigator.deviceMemory ?? 8,
      fingerprintRaw: fingerprint,
    };
  }
}
