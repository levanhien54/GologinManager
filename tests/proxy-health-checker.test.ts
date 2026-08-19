import { describe, it, expect, vi } from 'vitest';
import { ProxyHealthCheckerService } from '../src/desktop/main/services/proxy-health-checker.service';

describe('⚡ Pre-Launch Proxy Health Checker Service (Kiểm tra Proxy trước khi mở)', () => {
  it('trả về isAlive: true cho chế độ direct (không dùng proxy)', async () => {
    const result = await ProxyHealthCheckerService.checkProxyHealth({
      mode: 'direct',
      serverUrl: '',
    });
    expect(result.isAlive).toBe(true);
    expect(result.latencyMs).toBe(0);
  });

  it('xử lý URL proxy hợp lệ và trả về kết quả kiểm tra', async () => {
    // Mock TCP connection
    vi.spyOn(ProxyHealthCheckerService as any, 'testTcpConnection').mockResolvedValue(true);

    const result = await ProxyHealthCheckerService.checkProxyHealth({
      mode: 'http',
      serverUrl: 'http://127.0.0.1:8080',
    });

    expect(result.isAlive).toBe(true);
    expect(typeof result.latencyMs).toBe('number');
  });

  it('báo lỗi khi Proxy không thể kết nối (timeout/refused)', async () => {
    vi.spyOn(ProxyHealthCheckerService as any, 'testTcpConnection').mockResolvedValue(false);

    const result = await ProxyHealthCheckerService.checkProxyHealth({
      mode: 'http',
      serverUrl: 'http://192.168.99.99:9999',
    }, 100);

    expect(result.isAlive).toBe(false);
    expect(result.error).toContain('Không thể kết nối');
  });
});
