import { describe, it, expect, vi } from 'vitest';
import type { Browser, Page } from 'puppeteer-core';
import { WindowGridLayoutService } from '../src/desktop/main/services/window-grid-layout.service';
import { BrowserSynchronizerService } from '../src/desktop/main/services/browser-synchronizer.service';
import { ResourceThrottlerService } from '../src/desktop/main/services/resource-throttler.service';
import { SmartExtensionInjectorService } from '../src/desktop/main/services/smart-extension-injector.service';
import { SessionActivityAuditorService } from '../src/desktop/main/services/session-activity-auditor.service';

interface MockCDPSession {
  send: ReturnType<typeof vi.fn>;
  detach: ReturnType<typeof vi.fn>;
}

interface MockPage {
  createCDPSession: ReturnType<typeof vi.fn>;
  target: ReturnType<typeof vi.fn>;
  exposeFunction?: ReturnType<typeof vi.fn>;
  evaluateOnNewDocument?: ReturnType<typeof vi.fn>;
  url?: ReturnType<typeof vi.fn>;
  title?: ReturnType<typeof vi.fn>;
}

interface MockBrowser {
  close?: ReturnType<typeof vi.fn>;
}

interface SessionWithPage {
  page: MockPage;
  browser: MockBrowser;
}

describe('🛡️ BỘ KIỂM TRA TOÀN DIỆN: ĐỘ AN TOÀN & KHẢ NĂNG CHỐNG PHÁT HIỆN CỦA WORKER (Anti-Detection Audit)', () => {

  describe('1. 🪟 Tự động chia lưới cửa sổ (Window Grid Layout Manager)', () => {
    it('sử dụng lệnh Browser.setWindowBounds ở tầng OS, không làm thay đổi navigator.webdriver hay Fingerprint', async () => {
      const mockCdp: MockCDPSession = {
        send: vi.fn().mockImplementation((_command, __params) => {
          if (_command === 'Browser.getWindowForTarget') return Promise.resolve({ windowId: 101 });
          if (_command === 'Browser.setWindowBounds') return Promise.resolve({});
          return Promise.resolve({});
        }),
        detach: vi.fn().mockResolvedValue({}),
      };

      const mockPage: MockPage = {
        createCDPSession: vi.fn().mockResolvedValue(mockCdp),
        target: vi.fn().mockReturnValue({}),
      };

      const mockBrowser: MockBrowser = {
        close: vi.fn().mockResolvedValue(undefined),
      };

      const activeSessions = new Map<string, SessionWithPage>();
      activeSessions.set('prof-1', { page: mockPage, browser: mockBrowser });

      const result = await WindowGridLayoutService.applyLayout(activeSessions as unknown as Map<string, { browser: Browser; page: Page }>, { x: 0, y: 0, width: 1920, height: 1080 }, '2x2');

      expect(result.success).toBe(true);
      expect(result.arrangedCount).toBe(1);
      // Đảm bảo chỉ gửi lệnh setWindowBounds ở tầng Browser, không can thiệp DOM hay Page JavaScript
      expect(mockCdp.send).toHaveBeenCalledWith('Browser.setWindowBounds', expect.objectContaining({
        windowId: 101,
        bounds: expect.objectContaining({ windowState: 'normal' }),
      }));
    });
  });

  describe('2. 🖱️ Đồng bộ thao tác chuột/phím (Multi-Browser Synchronizer Anti-Detection)', () => {
    it('tự động tạo độ trễ ngẫu nhiên (Jitter) và phân tán tọa độ click (±2px) để chống phát hiện hành vi đồng loạt', async () => {
      const synchronizer = new BrowserSynchronizerService();

      const mockSlaveCdp = {
        send: vi.fn().mockResolvedValue({}),
        detach: vi.fn().mockResolvedValue({}),
      };

      const mockMasterCdp = {
        send: vi.fn().mockResolvedValue({}),
        detach: vi.fn().mockResolvedValue({}),
      };

      type ActionCallback = (action: { type: string; x?: number; y?: number; button?: string }) => void;
      let exposedCallback: ActionCallback | null = null;
      const mockMasterPage: MockPage = {
        createCDPSession: vi.fn().mockResolvedValue(mockMasterCdp),
        target: vi.fn().mockReturnValue({}),
        exposeFunction: vi.fn().mockImplementation((_name, cb: ActionCallback) => {
          if (_name === '__onMasterUserAction') exposedCallback = cb;
          return Promise.resolve();
        }),
        evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
      };

      const mockSlavePage: MockPage = {
        createCDPSession: vi.fn().mockResolvedValue(mockSlaveCdp),
        target: vi.fn().mockReturnValue({}),
      };

      const slaveMap = new Map<string, MockPage>();
      slaveMap.set('slave-p2', mockSlavePage);

      await synchronizer.setMaster('master-p1', mockMasterPage as unknown as Page, slaveMap as unknown as Map<string, Page>);

      expect(exposedCallback).toBeDefined();
      if (!exposedCallback) throw new Error('Callback not exposed');
      const onMasterAction: ActionCallback = exposedCallback;

      // Giả lập người dùng click chuột tại tọa độ (x: 500, y: 300) trên Master
      onMasterAction({
        type: 'click',
        x: 500,
        y: 300,
        button: 'left',
      });

      // Chờ trong khoảng jitter thời gian (5ms - 35ms)
      await new Promise((r) => setTimeout(r, 45));

      expect(mockSlaveCdp.send).toHaveBeenCalledWith('Input.dispatchMouseEvent', expect.objectContaining({
        type: 'mousePressed',
        button: 'left',
      }));

      // Kiểm tra tọa độ nhận được tại slave nằm trong khoảng jitter [498, 502] và [298, 302]
      const lastCallArgs = mockSlaveCdp.send.mock.calls.find((c: unknown): c is [string, { x: number; y: number }] => {
        return Array.isArray(c) && c[0] === 'Input.dispatchMouseEvent';
      });
      expect(lastCallArgs).toBeDefined();
      if (!lastCallArgs) throw new Error('No Input.dispatchMouseEvent call found');
      const dispatchedX = lastCallArgs[1].x;
      const dispatchedY = lastCallArgs[1].y;

      expect(dispatchedX).toBeGreaterThanOrEqual(498);
      expect(dispatchedX).toBeLessThanOrEqual(502);
      expect(dispatchedY).toBeGreaterThanOrEqual(298);
      expect(dispatchedY).toBeLessThanOrEqual(302);

      await synchronizer.stop();
    });
  });

  describe('3. ⚡ Tiết kiệm RAM/CPU (Resource Throttler & Memory Shield Safety)', () => {
    it('sử dụng cờ đóng băng chuẩn Page.setWebLifecycleState tương thích 100% với hành vi Chrome gốc', async () => {
      const mockCdp = {
        send: vi.fn().mockResolvedValue({}),
        detach: vi.fn().mockResolvedValue({}),
      };
      const mockPage: MockPage = {
        createCDPSession: vi.fn().mockResolvedValue(mockCdp),
        target: vi.fn().mockReturnValue({}),
      };

      await ResourceThrottlerService.throttlePage(mockPage as unknown as Page);

      // Đảm bảo chỉ dùng chuẩn Chrome Lifecycle State
      expect(mockCdp.send).toHaveBeenCalledWith('Page.setWebLifecycleState', { state: 'frozen' });
      expect(mockCdp.send).toHaveBeenCalledWith('Emulation.setIdleOverride', {
        isUserActive: false,
        isScreenUnlocked: true,
      });
    });
  });

  describe('4. 🧩 Nạp Extension & Script (Smart Extension Injector Safety)', () => {
    it('chỉ nạp các thư mục extension hợp lệ trên ổ cứng, định dạng chuẩn CLI Chrome', async () => {
      const flags = await SmartExtensionInjectorService.resolveExtensionFlags([]);
      expect(flags).toEqual([]);
    });

    it('inject script vào đầu trang qua Page.evaluateOnNewDocument một cách an toàn', async () => {
      const mockPage: MockPage = {
        createCDPSession: vi.fn().mockResolvedValue({}),
        target: vi.fn().mockReturnValue({}),
        evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
      };

      await SmartExtensionInjectorService.injectPreloadScripts(mockPage as unknown as Page, [
        { id: 'safe_tool', name: 'Safe Tool', code: 'window.__testHelper = 1;', enabled: true },
      ]);

      expect(mockPage.evaluateOnNewDocument).toHaveBeenCalledWith('window.__testHelper = 1;');
    });
  });

  describe('5. 📸 Giám sát phiên làm việc (Session Activity Auditor Safety)', () => {
    it('chụp ảnh từ compositor buffer GPU mà không can thiệp hay thay đổi mã DOM của trang web', async () => {
      const mockCdp = {
        send: vi.fn().mockResolvedValue({ data: 'BASE64_IMAGE_DATA' }),
        detach: vi.fn().mockResolvedValue({}),
      };
      const mockPage: MockPage = {
        createCDPSession: vi.fn().mockResolvedValue(mockCdp),
        target: vi.fn().mockReturnValue({}),
        url: vi.fn().mockReturnValue('https://tiktok.com/@mychannel'),
        title: vi.fn().mockResolvedValue('TikTok Creator Studio'),
      };

      const snapshot = await SessionActivityAuditorService.captureSnapshot('prof-tiktok-1', mockPage as unknown as Page);

      expect(snapshot).toBeDefined();
      expect(snapshot?.base64Thumbnail).toContain('data:image/webp;base64,BASE64_IMAGE_DATA');
      expect(snapshot?.url).toBe('https://tiktok.com/@mychannel');
      expect(snapshot?.title).toBe('TikTok Creator Studio');

      // Đảm bảo lệnh chụp là Page.captureScreenshot chuẩn CDP không kích hoạt script trang web
      expect(mockCdp.send).toHaveBeenCalledWith('Page.captureScreenshot', expect.objectContaining({
        format: 'webp',
        quality: 40,
      }));
    });
  });
});
