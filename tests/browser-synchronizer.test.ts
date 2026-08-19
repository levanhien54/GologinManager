import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BrowserSynchronizerService } from '../src/desktop/main/services/browser-synchronizer.service';

describe('🖱️ Browser Synchronizer Service (Đồng bộ thao tác chuột & phím đa profile)', () => {
  let synchronizer: BrowserSynchronizerService;

  beforeEach(() => {
    synchronizer = new BrowserSynchronizerService();
  });

  it('khởi tạo với trạng thái ban đầu là Inactive', () => {
    const status = synchronizer.getStatus();
    expect(status.isActive).toBe(false);
    expect(status.masterProfileId).toBeNull();
    expect(status.slaveProfileIds).toEqual([]);
    expect(status.totalActionsMirrored).toBe(0);
  });

  it('thiết lập Master và kết nối các Slave CDP sessions', async () => {
    const mockMasterCdp = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockMasterPage = {
      createCDPSession: vi.fn().mockResolvedValue(mockMasterCdp),
      exposeFunction: vi.fn().mockResolvedValue({}),
      evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
      evaluate: vi.fn().mockResolvedValue({}),
      target: vi.fn().mockReturnValue({}),
    } as unknown as import('puppeteer-core').Page;

    const mockSlaveCdp1 = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockSlavePage1 = {
      createCDPSession: vi.fn().mockResolvedValue(mockSlaveCdp1),
      target: vi.fn().mockReturnValue({}),
    } as unknown as import('puppeteer-core').Page;

    const slaveMap = new Map<string, import('puppeteer-core').Page>();
    slaveMap.set('slave-1', mockSlavePage1);

    const status = await synchronizer.setMaster('master-p1', mockMasterPage, slaveMap);

    expect(status.isActive).toBe(true);
    expect(status.masterProfileId).toBe('master-p1');
    expect(status.slaveProfileIds).toContain('slave-1');
    expect(mockMasterPage.evaluateOnNewDocument).toHaveBeenCalledOnce();
    expect(mockMasterPage.evaluate).toHaveBeenCalledOnce();
  });

  it('dừng đồng bộ và giải phóng toàn bộ CDP sessions', async () => {
    const status = await synchronizer.stop();
    expect(status.isActive).toBe(false);
    expect(status.masterProfileId).toBeNull();
    expect(status.slaveProfileIds).toHaveLength(0);
  });
});
