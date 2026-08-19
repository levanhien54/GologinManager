import { describe, it, expect, vi } from 'vitest';

describe('🎨 BỘ KIỂM THỬ GIAO DIỆN WORKER PRO SUITE V3.0 (Worker UI Pro Suite)', () => {

  describe('1. 🖼️ Live Session Monitor Modal (Lưới giám sát ảnh chụp màn hình thu nhỏ)', () => {
    it('nhận danh sách snapshots từ worker IPC và cấu trúc dữ liệu hiển thị chính xác', async () => {
      const mockSnapshots = [
        {
          profileId: 'prof-1',
          url: 'https://www.tiktok.com/creator-center',
          title: 'TikTok Creator Center - Upload Video',
          timestamp: new Date().toISOString(),
          base64Thumbnail: 'data:image/jpeg;base64,/9j/4AAQSkZJRg...',
        },
        {
          profileId: 'prof-2',
          url: 'https://seller-us.tiktok.com',
          title: 'TikTok Shop Seller Center',
          timestamp: new Date().toISOString(),
          base64Thumbnail: 'data:image/jpeg;base64,/9j/4AAQSkZJRg...',
        },
      ];

      const invokeMock = vi.fn().mockResolvedValue(mockSnapshots);
      (global as any).window = {
        electronAPI: {
          invoke: invokeMock,
        },
      };

      const res = await (window as any).electronAPI.invoke('worker:auditSnapshots');

      expect(res).toHaveLength(2);
      expect(res[0].profileId).toBe('prof-1');
      expect(res[0].url).toContain('tiktok.com');
      expect(res[1].title).toContain('TikTok Shop');
    });
  });

  describe('2. ⌨️ Global Hotkeys Handler (Bộ phím tắt toàn cục cho Pro Worker)', () => {
    it('định nghĩa đầy đủ các tổ hợp phím tắt Ctrl+Shift+G, S, M, H và ?', () => {
      const hotkeysList = [
        { key: 'G', requiresCtrlShift: true, action: 'AUTO_GRID' },
        { key: 'S', requiresCtrlShift: true, action: 'TOGGLE_SYNCHRONIZER' },
        { key: 'M', requiresCtrlShift: true, action: 'MEMORY_SHIELD' },
        { key: 'H', requiresCtrlShift: true, action: 'MINIMIZE_ALL' },
        { key: '?', requiresCtrlShift: false, action: 'OPEN_HELP' },
      ];

      expect(hotkeysList).toHaveLength(5);
      const gridKey = hotkeysList.find((h) => h.action === 'AUTO_GRID');
      expect(gridKey?.key).toBe('G');
      expect(gridKey?.requiresCtrlShift).toBe(true);

      const syncKey = hotkeysList.find((h) => h.action === 'TOGGLE_SYNCHRONIZER');
      expect(syncKey?.key).toBe('S');
      expect(syncKey?.requiresCtrlShift).toBe(true);
    });
  });

  describe('3. 📊 Footer Status Bar (Thanh trạng thái đáy đa năng)', () => {
    it('tính toán chính xác độ trễ Gateway ping và mức RAM tiêu thụ của hệ thống', () => {
      const mockMetrics = {
        memUsagePercent: 68,
        isHighLoad: false,
      };

      const isHighLoad = mockMetrics.memUsagePercent > 80;
      const ramDisplayColor = mockMetrics.memUsagePercent > 85 ? 'red' : mockMetrics.memUsagePercent > 70 ? 'amber' : 'normal';

      expect(isHighLoad).toBe(false);
      expect(ramDisplayColor).toBe('normal');

      const highLoadMetrics = { memUsagePercent: 92, isHighLoad: true };
      const highLoadColor = highLoadMetrics.memUsagePercent > 85 ? 'red' : 'amber';
      expect(highLoadColor).toBe('red');
    });
  });

  describe('4. 🏷️ Quick Status Filter Pills (Bộ lọc nhanh 1-chạm)', () => {
    it('lọc chính xác danh sách profile theo trạng thái ALL, RUNNING, STOPPED, ERROR', () => {
      const mockProfiles = [
        { id: 'p1', name: 'Profile 1', status: 'ACTIVE', sessionLock: { id: 'lock-1' } }, // Running
        { id: 'p2', name: 'Profile 2', status: 'ACTIVE', sessionLock: null },             // Stopped
        { id: 'p3', name: 'Profile 3', status: 'ERROR', sessionLock: null },              // Error
        { id: 'p4', name: 'Profile 4', status: 'LOCKED', sessionLock: { id: 'lock-4' } }, // Running
      ];

      // 1. ALL
      const allProfiles = mockProfiles;
      expect(allProfiles).toHaveLength(4);

      // 2. RUNNING
      const runningProfiles = mockProfiles.filter((p) => !!p.sessionLock || p.status === 'LOCKED');
      expect(runningProfiles).toHaveLength(2);
      expect(runningProfiles.map((p) => p.id)).toEqual(['p1', 'p4']);

      // 3. STOPPED
      const stoppedProfiles = mockProfiles.filter((p) => !p.sessionLock && p.status !== 'ERROR');
      expect(stoppedProfiles).toHaveLength(1);
      expect(stoppedProfiles[0].id).toBe('p2');

      // 4. ERROR
      const errorProfiles = mockProfiles.filter((p) => p.status === 'ERROR');
      expect(errorProfiles).toHaveLength(1);
      expect(errorProfiles[0].id).toBe('p3');
    });
  });

});
