import fs from 'node:fs/promises';
import type { Page } from 'puppeteer-core';
import { logger } from '../utils/logger';

export interface PreloadScriptConfig {
  id: string;
  name: string;
  code: string;
  enabled: boolean;
}

export class SmartExtensionInjectorService {
  private static defaultScripts: PreloadScriptConfig[] = [
    {
      id: 'tiktok_quick_helper',
      name: 'TikTok Quick Copy & Tools',
      code: `
        // TikTok Assistant Helper
        window.__gologinHelperLoaded = true;
        console.log('[GologinHelper] Helper script injected successfully');
      `,
      enabled: true,
    },
  ];

  /**
   * Chuẩn bị danh sách đường dẫn Extension cần nạp vào Browser Flags.
   */
  static async resolveExtensionFlags(extensionPaths: string[] = []): Promise<string[]> {
    const validPaths: string[] = [];

    for (const extPath of extensionPaths) {
      try {
        const stat = await fs.stat(extPath);
        if (stat.isDirectory()) {
          validPaths.push(extPath);
        }
      } catch {
        // Path does not exist or inaccessible, skip safely
      }
    }

    if (validPaths.length === 0) return [];

    const joined = validPaths.join(',');
    return [
      `--load-extension=${joined}`,
      `--disable-extensions-except=${joined}`,
    ];
  }

  /**
   * Inject các đoạn mã JavaScript tiện ích vào đầu mọi trang web khi khởi chạy.
   */
  static async injectPreloadScripts(page: Page, scripts: PreloadScriptConfig[] = this.defaultScripts): Promise<void> {
    for (const script of scripts) {
      if (script.enabled && script.code.trim()) {
        try {
          await page.evaluateOnNewDocument(script.code);
        } catch (err: unknown) {
          logger.warn('[SmartExtension] Không thể inject preload script', {
            scriptId: script.id,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }
  }
}
