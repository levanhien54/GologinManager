import { decryptSecret, SecretDecryptionError } from '../utils/crypto';
import { cookieItemSchema } from '@shared/schemas/profile.schema';
import type { CleanLaunchPayload, CookieItem } from '@shared/types/session.types';
import { normalizeCookies, normalizeLocalStorage } from './cookie-state.service';
import { z } from 'zod';

interface ProfileInput {
  id: string;
  gologinId: string;
  name: string;
  userAgent?: string | null;
  screenResolution?: string | null;
  language?: string | null;
  timezone?: string | null;
  webglVendor?: string | null;
  webglRenderer?: string | null;
  fingerprintRaw?: unknown;
  cachedCookies?: unknown;
  cachedLocalStorage?: unknown;
}

interface ProxyInput {
  host: string;
  port: number;
  protocol: string;
  status?: string;
  username?: string | null;
  password?: string | null;
}

const finiteNumberSchema = z.number().finite();
const nonEmptyStringSchema = z.string().trim().min(1);
const nullableStringSchema = z.union([z.string(), z.null()]);
const brandSchema = z.object({
  brand: nonEmptyStringSchema,
  version: nonEmptyStringSchema,
}).passthrough();
const userAgentDataSchema = z.object({
  brands: z.array(brandSchema),
  mobile: z.boolean(),
  platform: z.string(),
  architecture: z.string(),
  bitness: z.string(),
  fullVersionList: z.array(brandSchema),
  model: z.string(),
  platformVersion: z.string(),
  uaFullVersion: z.string(),
}).passthrough();
const extraPropertiesSchema = z.object({
  vendorFlavors: z.array(z.string()),
  globalPrivacyControl: z.union([z.boolean(), z.null()]),
  pdfViewerEnabled: z.union([z.boolean(), z.null()]),
  installedApps: z.array(z.unknown()),
  isBluetoothSupported: z.boolean().optional(),
}).passthrough();
const screenSchema = z.object({
  availHeight: finiteNumberSchema,
  availWidth: finiteNumberSchema,
  availTop: finiteNumberSchema,
  availLeft: finiteNumberSchema,
  colorDepth: finiteNumberSchema,
  height: z.number().int().min(240).max(16_384),
  pixelDepth: finiteNumberSchema,
  width: z.number().int().min(240).max(16_384),
  devicePixelRatio: z.number().finite().positive(),
  pageXOffset: finiteNumberSchema,
  pageYOffset: finiteNumberSchema,
  innerHeight: finiteNumberSchema,
  outerHeight: finiteNumberSchema,
  outerWidth: finiteNumberSchema,
  innerWidth: finiteNumberSchema,
  screenX: finiteNumberSchema,
  clientWidth: finiteNumberSchema,
  clientHeight: finiteNumberSchema,
  hasHDR: z.boolean(),
}).passthrough();
const navigatorSchema = z.object({
  userAgent: nonEmptyStringSchema,
  userAgentData: userAgentDataSchema,
  doNotTrack: nullableStringSchema,
  appCodeName: nonEmptyStringSchema,
  appName: nonEmptyStringSchema,
  appVersion: nonEmptyStringSchema,
  oscpu: nullableStringSchema,
  webdriver: z.boolean(),
  language: nonEmptyStringSchema,
  languages: z.array(nonEmptyStringSchema).min(1),
  platform: nonEmptyStringSchema,
  deviceMemory: z.number().finite().positive().optional(),
  hardwareConcurrency: z.number().int().positive(),
  product: nonEmptyStringSchema,
  productSub: z.string(),
  vendor: z.string(),
  vendorSub: nullableStringSchema,
  maxTouchPoints: z.number().int().nonnegative().optional(),
  extraProperties: extraPropertiesSchema,
}).passthrough();
const codecRecordSchema = z.record(z.string()).refine(
  (record) => Object.keys(record).length > 0,
  'Codec record must not be empty',
);
const mimeTypeSchema = z.object({
  type: z.string(),
  suffixes: z.string(),
  description: z.string(),
  enabledPlugin: z.string(),
}).passthrough();
const pluginSchema = z.object({
  name: z.string(),
  description: z.string(),
  filename: z.string(),
  mimeTypes: z.array(mimeTypeSchema),
}).passthrough();
const pluginsDataSchema = z.object({
  plugins: z.array(pluginSchema),
  mimeTypes: z.array(z.string()),
}).passthrough();
const multimediaDeviceSchema = z.object({
  deviceId: z.string(),
  kind: nonEmptyStringSchema,
  label: z.string(),
  groupId: z.string(),
}).passthrough();
const multimediaDevicesSchema = z.object({
  speakers: z.array(multimediaDeviceSchema),
  micros: z.array(multimediaDeviceSchema),
  webcams: z.array(multimediaDeviceSchema),
}).passthrough();
const fingerprintScalarSchema = z.union([
  z.string(),
  finiteNumberSchema,
  z.boolean(),
  z.null(),
]);

const launchFingerprintSchema = z.object({
  navigator: navigatorSchema,
  screen: screenSchema,
  videoCodecs: codecRecordSchema,
  audioCodecs: codecRecordSchema,
  pluginsData: pluginsDataSchema,
  battery: z.record(fingerprintScalarSchema).optional(),
  videoCard: z.object({
    vendor: nonEmptyStringSchema,
    renderer: nonEmptyStringSchema,
  }).passthrough(),
  multimediaDevices: multimediaDevicesSchema,
  fonts: z.array(nonEmptyStringSchema),
  mockWebRTC: z.boolean(),
  slim: z.boolean().optional(),
}).passthrough();

export class LaunchPayloadValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LaunchPayloadValidationError';
  }
}

function readCookies(value: unknown): CookieItem[] {
  if (value === null || value === undefined) return [];
  const parsed = cookieItemSchema.array().safeParse(value);
  if (!parsed.success) {
    throw new LaunchPayloadValidationError('Profile contains invalid stored cookie state');
  }
  return normalizeCookies(parsed.data);
}

function assertCanonicalField(field: string, value: string | null | undefined, canonical: string): void {
  const normalized = value?.trim();
  if (normalized && normalized !== canonical) {
    throw new LaunchPayloadValidationError(`Profile ${field} conflicts with canonical fingerprint`);
  }
}

export class PayloadSanitizerService {
  static prepareLaunchPayload(profile: ProfileInput, proxy: ProxyInput | null, sessionId: string): CleanLaunchPayload {
    const parsedFingerprint = launchFingerprintSchema.safeParse(profile.fingerprintRaw);
    if (!parsedFingerprint.success) {
      throw new LaunchPayloadValidationError('Profile does not contain a complete launch fingerprint');
    }
    const fingerprint = parsedFingerprint.data;
    const userAgent = fingerprint.navigator.userAgent;
    const language = fingerprint.navigator.language;
    const webglVendor = fingerprint.videoCard.vendor;
    const webglRenderer = fingerprint.videoCard.renderer;
    assertCanonicalField('user agent', profile.userAgent, userAgent);
    assertCanonicalField(
      'screen resolution',
      profile.screenResolution,
      `${fingerprint.screen.width}x${fingerprint.screen.height}`,
    );
    assertCanonicalField('language', profile.language, language);
    assertCanonicalField('WebGL vendor', profile.webglVendor, webglVendor);
    assertCanonicalField('WebGL renderer', profile.webglRenderer, webglRenderer);
    const timezone = profile.timezone?.trim();
    if (!timezone) {
      throw new LaunchPayloadValidationError('Profile does not contain a launch timezone');
    }

    const browserArgs: CleanLaunchPayload['browserArgs'] = {
      userAgent,
      windowSize: { width: fingerprint.screen.width, height: fingerprint.screen.height },
      locale: language,
      timezone,
      webrtcMode: 'disabled',
      webglVendor,
      webglRenderer,
      extraFlags: [
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-blink-features=AutomationControlled',
        '--webrtc-ip-handling-policy=disable_non_proxied_udp',
        '--force-webrtc-ip-handling-policy',
        `--lang=${language.split(',')[0]}`,
      ],
      extensionPaths: [],
      fingerprint,
    };

    let proxyConfig: CleanLaunchPayload['proxyConfig'] = { mode: 'direct', serverUrl: '' };
    const protocol = proxy?.protocol.toLowerCase();
    if (proxy) {
      if (proxy.status !== 'ACTIVE') {
        throw new LaunchPayloadValidationError('Assigned proxy is not active');
      }
      if (!protocol || !['http', 'https', 'socks4', 'socks5'].includes(protocol)) {
        throw new LaunchPayloadValidationError('Assigned proxy protocol is unsupported');
      }
      if ((proxy.username && !proxy.password) || (!proxy.username && proxy.password)) {
        throw new LaunchPayloadValidationError('Assigned proxy credentials are incomplete');
      }
      let decryptedPassword: string;
      try {
        decryptedPassword = proxy.username && proxy.password ? decryptSecret(proxy.password) : '';
      } catch (error: unknown) {
        if (error instanceof SecretDecryptionError) {
          throw new LaunchPayloadValidationError('Assigned proxy credentials could not be decrypted');
        }
        throw error;
      }
      proxyConfig = {
        mode: protocol as CleanLaunchPayload['proxyConfig']['mode'],
        serverUrl: `${protocol}://${proxy.host}:${proxy.port}`,
        auth: proxy.username && decryptedPassword
          ? { username: proxy.username, password: decryptedPassword }
          : undefined,
      };
    }

    const localStorage = normalizeLocalStorage(profile.cachedLocalStorage);

    return {
      sessionId,
      profileId: profile.id,
      gologinProfileId: profile.gologinId,
      name: profile.name,
      browserArgs,
      proxyConfig,
      cookies: readCookies(profile.cachedCookies),
      localStorage,
    };
  }
}

export function sanitizeLaunchPayload(profile: ProfileInput, proxy: ProxyInput | null, sessionId: string): CleanLaunchPayload {
  return PayloadSanitizerService.prepareLaunchPayload(profile, proxy, sessionId);
}
