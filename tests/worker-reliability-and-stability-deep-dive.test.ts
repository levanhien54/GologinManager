import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ZombieProcessCleanerService } from '../src/desktop/main/services/zombie-process-cleaner';
import { ProxyHealthCheckerService } from '../src/desktop/main/services/proxy-health-checker.service';
import { WindowGridLayoutService } from '../src/desktop/main/services/window-grid-layout.service';
import { BrowserSynchronizerService } from '../src/desktop/main/services/browser-synchronizer.service';
import { ResourceThrottlerService } from '../src/desktop/main/services/resource-throttler.service';

describe('⚡ BỘ KIỂM THỬ CHUYÊN SÂU CÁC CHỨC NĂNG MỚI (Deep-Dive Testing Suite)', () => {

  describe('1. 🧹 Kiểm thử Dọn dẹp Tiến trình & Thư mục tạm mồ côi (Zombie Cleaner Test)', () => {
    const testTmpDirs: string[] = [];

    beforeEach(async () => {
      const baseTmp = os.tmpdir();
      // Tạo các thư mục rác giả lập
      const dir1 = path.join(baseTmp, `orbita-test-orphan-${Date.now()}-1`);
      const dir2 = path.join(baseTmp, `gologin-temp-orphan-${Date.now()}-2`);
      await fs.mkdir(dir1, { recursive: true });
      await fs.mkdir(dir2, { recursive: true });
      await fs.writeFile(path.join(dir1, 'dummy.log'), 'dummy crash log');
      await fs.writeFile(path.join(dir2, 'cache.tmp'), 'dummy cache data');
      testTmpDirs.push(dir1, dir2);
    });

    afterEach(async () => {
      for (const d of testTmpDirs) {
        await fs.rm(d, { recursive: true, force: true }).catch(() => {});
      }
    });

    it('chỉ xóa thư mục gologin-temp-* và bảo toàn thư mục orbita-* không thuộc quyền sở hữu', async () => {
      const result = await ZombieProcessCleanerService.cleanupStartupZombies();
      expect(result.cleanedTempDirsCount).toBeGreaterThanOrEqual(1);

      const orbitaExists = await fs.access(testTmpDirs[0]).then(() => true).catch(() => false);
      const gologinTempExists = await fs.access(testTmpDirs[1]).then(() => true).catch(() => false);
      expect(orbitaExists).toBe(true);
      expect(gologinTempExists).toBe(false);
    });
  });

  describe('2. ⚡ Kiểm thử Kiểm tra Proxy trước khi mở (Pre-Launch Proxy Health Test)', () => {
    it('chế độ trực tiếp (Direct) luôn phản hồi hợp lệ trong 0ms', async () => {
      const res = await ProxyHealthCheckerService.checkProxyHealth({ mode: 'direct', serverUrl: '' });
      expect(res.isAlive).toBe(true);
      expect(res.latencyMs).toBe(0);
    });

    it('báo lỗi rõ ràng và không treo ứng dụng khi gặp URL Proxy sai định dạng', async () => {
      const res = await ProxyHealthCheckerService.checkProxyHealth({ mode: 'http', serverUrl: 'not_a_valid_url' });
      expect(res.isAlive).toBe(false);
      expect(res.error).toBeDefined();
    });

    it('đo lường độ trễ mạng chính xác khi kết nối tới Proxy hoạt động', async () => {
      vi.spyOn(ProxyHealthCheckerService as any, 'testTcpConnection').mockImplementation(async () => {
        await new Promise((r) => setTimeout(r, 20));
        return true;
      });

      const res = await ProxyHealthCheckerService.checkProxyHealth({
        mode: 'http',
        serverUrl: 'http://127.0.0.1:8080',
      });

      expect(res.isAlive).toBe(true);
      expect(res.latencyMs).toBeGreaterThanOrEqual(15);
    });

    it('chặn mở trình duyệt và trả về lý do khi Proxy bị gián đoạn (Connection Refused)', async () => {
      vi.spyOn(ProxyHealthCheckerService as any, 'testTcpConnection').mockResolvedValue(false);

      const res = await ProxyHealthCheckerService.checkProxyHealth({
        mode: 'socks5',
        serverUrl: 'socks5://10.255.255.1:1080',
      }, 50);

      expect(res.isAlive).toBe(false);
      expect(res.error).toContain('Không thể kết nối');
    });
  });

  describe('3. 🪟 Kiểm thử Tính toán Chia lưới Cửa sổ (Window Grid Layout Calculation)', () => {
    it('tính toán vị trí chính xác cho màn hình Full HD (1920x1080) ở chế độ 2x2', () => {
      const slots = WindowGridLayoutService.calculateGridSlots(['p1', 'p2', 'p3', 'p4'], { x: 0, y: 0, width: 1920, height: 1080 }, '2x2');
      expect(slots).toHaveLength(4);
      expect(slots[0]).toMatchObject({ left: 5, top: 5, width: 952, height: 532 });
      expect(slots[1]).toMatchObject({ left: 962, top: 5, width: 952, height: 532 });
      expect(slots[2]).toMatchObject({ left: 5, top: 542, width: 952, height: 532 });
      expect(slots[3]).toMatchObject({ left: 962, top: 542, width: 952, height: 532 });
    });

    it('tính toán vị trí chính xác cho chế độ Lưới 6 ô (2x3) trên màn hình 2K (2560x1440)', () => {
      const slots = WindowGridLayoutService.calculateGridSlots(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'], { x: 0, y: 0, width: 2560, height: 1440 }, '2x3');
      expect(slots).toHaveLength(6);
      expect(slots[0].width).toBe(846);
      expect(slots[0].height).toBe(712);
    });

    it('tính toán vị trí chính xác cho chế độ Xếp tầng (Cascade)', () => {
      const slots = WindowGridLayoutService.calculateGridSlots(['p1', 'p2', 'p3'], { x: 0, y: 0, width: 1920, height: 1080 }, 'cascade');
      expect(slots).toHaveLength(3);
      expect(slots[0].left).toBe(0);
      expect(slots[1].left).toBe(35);
      expect(slots[2].left).toBe(70);
    });
  });

  describe('4. 🖱️ Kiểm thử Tàng hình & Phân tán Tọa độ Chuột Đồng Bộ (Synchronizer Human Variance)', () => {
    it('mỗi cửa sổ phụ nhận tọa độ với độ lệch sinh học ±2px và thời gian delay 5-25ms', async () => {
      const synchronizer = new BrowserSynchronizerService();
      const mockSlaveCdp = {
        send: vi.fn().mockResolvedValue({}),
        detach: vi.fn().mockResolvedValue({}),
      };

      let actionCallback: any = null;
      const mockMasterPage: any = {
        createCDPSession: vi.fn().mockResolvedValue({ send: vi.fn().mockResolvedValue({}), detach: vi.fn().mockResolvedValue({}) }),
        exposeFunction: vi.fn().mockImplementation((name, cb) => {
          if (name === '__onMasterUserAction') actionCallback = cb;
          return Promise.resolve();
        }),
        evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
      };

      const mockSlavePage: any = {
        createCDPSession: vi.fn().mockResolvedValue(mockSlaveCdp),
      };

      const slaveMap = new Map<string, any>();
      slaveMap.set('slave-1', mockSlavePage);

      await synchronizer.setMaster('master-1', mockMasterPage, slaveMap);

      // Bắn 10 thao tác click để kiểm tra tính đa dạng phân tán tọa độ
      const sentX = 800;
      const sentY = 600;

      for (let i = 0; i < 10; i++) {
        actionCallback({
          type: 'click',
          x: sentX,
          y: sentY,
          button: 'left',
        });
      }

      await new Promise((r) => setTimeout(r, 60));

      const clickCalls = mockSlaveCdp.send.mock.calls.filter((c: any) => c[0] === 'Input.dispatchMouseEvent' && c[1].type === 'mousePressed');
      expect(clickCalls.length).toBe(10);

      // Kiểm tra tất cả các tọa độ nhận được đều nằm trong vùng [798, 802] và [598, 602]
      for (const call of clickCalls) {
        expect(call[1].x).toBeGreaterThanOrEqual(798);
        expect(call[1].x).toBeLessThanOrEqual(802);
        expect(call[1].y).toBeGreaterThanOrEqual(598);
        expect(call[1].y).toBeLessThanOrEqual(602);
      }

      await synchronizer.stop();
    });
  });

  describe('5. ⚡ Kiểm thử Đóng băng Tab Giảm Tải RAM/CPU (Resource Throttler Deep Test)', () => {
    it('đưa toàn bộ tab về trạng thái frozen và kích hoạt chế độ tiết kiệm tài nguyên', async () => {
      const mockCdp = { send: vi.fn().mockResolvedValue({}), detach: vi.fn().mockResolvedValue({}) };
      const mockPage: any = { createCDPSession: vi.fn().mockResolvedValue(mockCdp) };

      const activeSessions = new Map<string, any>();
      activeSessions.set('prof-1', { page: mockPage });
      activeSessions.set('prof-2', { page: mockPage });

      const res = await ResourceThrottlerService.optimizeAllSessions(activeSessions);
      expect(res.optimizedCount).toBe(2);
      expect(mockCdp.send).toHaveBeenCalledWith('Page.setWebLifecycleState', { state: 'frozen' });
    });
  });

});
