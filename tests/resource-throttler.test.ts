import { describe, it, expect, vi } from 'vitest';
import { ResourceThrottlerService } from '../src/desktop/main/services/resource-throttler.service';

describe('⚡ Resource Throttler & Memory Shield Service (Tối ưu RAM/CPU Worker)', () => {
  it('đọc chỉ số phần cứng hợp lệ từ hệ điều hành', () => {
    const metrics = ResourceThrottlerService.getMetrics();
    expect(metrics.totalMemMb).toBeGreaterThan(0);
    expect(metrics.freeMemMb).toBeGreaterThan(0);
    expect(metrics.memUsagePercent).toBeGreaterThanOrEqual(0);
    expect(metrics.memUsagePercent).toBeLessThanOrEqual(100);
    expect(metrics.cpuCount).toBeGreaterThan(0);
  });

  it('gửi lệnh đóng băng lifecycle state khi throttle một page', async () => {
    const mockCdp = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockPage: any = {
      createCDPSession: vi.fn().mockResolvedValue(mockCdp),
    };

    await ResourceThrottlerService.throttlePage(mockPage);

    expect(mockCdp.send).toHaveBeenCalledWith('Page.setWebLifecycleState', { state: 'frozen' });
    expect(mockCdp.send).toHaveBeenCalledWith('Emulation.setIdleOverride', {
      isUserActive: false,
      isScreenUnlocked: true,
    });
    expect(mockCdp.detach).toHaveBeenCalled();
  });

  it('đánh thức page khi unthrottle', async () => {
    const mockCdp = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockPage: any = {
      createCDPSession: vi.fn().mockResolvedValue(mockCdp),
    };

    await ResourceThrottlerService.unthrottlePage(mockPage);

    expect(mockCdp.send).toHaveBeenCalledWith('Page.setWebLifecycleState', { state: 'active' });
    expect(mockCdp.send).toHaveBeenCalledWith('Emulation.setFocusEmulationEnabled', { enabled: true });
    expect(mockCdp.detach).toHaveBeenCalled();
  });
});
