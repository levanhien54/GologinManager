import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BrowserSynchronizerService } from '../src/desktop/main/services/browser-synchronizer.service';

describe('🖱️ Browser Synchronizer Panel & Broadcast Tools', () => {
  let synchronizer: BrowserSynchronizerService;

  beforeEach(() => {
    synchronizer = new BrowserSynchronizerService();
  });

  it('filters target slave IDs when explicit targetSlaveIds list is provided', async () => {
    const mockMasterCdp = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockMasterPage = {
      createCDPSession: vi.fn().mockResolvedValue(mockMasterCdp),
      exposeFunction: vi.fn().mockResolvedValue({}),
      evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
      evaluate: vi.fn().mockResolvedValue({}),
    } as unknown as import('puppeteer-core').Page;

    const mockSlaveCdp1 = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockSlavePage1 = {
      createCDPSession: vi.fn().mockResolvedValue(mockSlaveCdp1),
    } as unknown as import('puppeteer-core').Page;

    const mockSlaveCdp2 = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockSlavePage2 = {
      createCDPSession: vi.fn().mockResolvedValue(mockSlaveCdp2),
    } as unknown as import('puppeteer-core').Page;

    const slaveMap = new Map<string, import('puppeteer-core').Page>();
    slaveMap.set('slave-1', mockSlavePage1);
    slaveMap.set('slave-2', mockSlavePage2);

    // Only attach slave-2
    const status = await synchronizer.setMaster('master-p1', mockMasterPage, slaveMap, ['slave-2']);

    expect(status.isActive).toBe(true);
    expect(status.masterProfileId).toBe('master-p1');
    expect(status.slaveProfileIds).toEqual(['slave-2']);
    expect(mockSlavePage1.createCDPSession).not.toHaveBeenCalled();
    expect(mockSlavePage2.createCDPSession).toHaveBeenCalledOnce();
  });

  it('broadcasts URL navigation to master and all active slaves', async () => {
    const mockMasterCdp = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockMasterPage = {
      createCDPSession: vi.fn().mockResolvedValue(mockMasterCdp),
      exposeFunction: vi.fn().mockResolvedValue({}),
      evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
      evaluate: vi.fn().mockResolvedValue({}),
    } as unknown as import('puppeteer-core').Page;

    const mockSlaveCdp1 = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockSlavePage1 = {
      createCDPSession: vi.fn().mockResolvedValue(mockSlaveCdp1),
    } as unknown as import('puppeteer-core').Page;

    const slaveMap = new Map<string, import('puppeteer-core').Page>();
    slaveMap.set('slave-1', mockSlavePage1);

    await synchronizer.setMaster('master-p1', mockMasterPage, slaveMap);

    const result = await synchronizer.broadcastUrl('tiktok.com/foryou');
    expect(result.success).toBe(true);
    expect(result.navigatedCount).toBe(2);
    expect(mockMasterCdp.send).toHaveBeenCalledWith('Page.navigate', { url: 'https://tiktok.com/foryou' });
  });

  it('broadcasts text insertion to master and active slaves', async () => {
    const mockMasterCdp = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockMasterPage = {
      createCDPSession: vi.fn().mockResolvedValue(mockMasterCdp),
      exposeFunction: vi.fn().mockResolvedValue({}),
      evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
      evaluate: vi.fn().mockResolvedValue({}),
    } as unknown as import('puppeteer-core').Page;

    const mockSlaveCdp1 = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockSlavePage1 = {
      createCDPSession: vi.fn().mockResolvedValue(mockSlaveCdp1),
    } as unknown as import('puppeteer-core').Page;

    const slaveMap = new Map<string, import('puppeteer-core').Page>();
    slaveMap.set('slave-1', mockSlavePage1);

    await synchronizer.setMaster('master-p1', mockMasterPage, slaveMap);

    const result = await synchronizer.broadcastText('hello #tiktok');
    expect(result.success).toBe(true);
    expect(result.insertedCount).toBe(2);
    expect(mockMasterCdp.send).toHaveBeenCalledWith('Input.insertText', { text: 'hello #tiktok' });
  });

  it('broadcasts scroll events to master and active slaves', async () => {
    const mockMasterCdp = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockMasterPage = {
      createCDPSession: vi.fn().mockResolvedValue(mockMasterCdp),
      exposeFunction: vi.fn().mockResolvedValue({}),
      evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
      evaluate: vi.fn().mockResolvedValue({}),
    } as unknown as import('puppeteer-core').Page;

    const mockSlaveCdp1 = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockSlavePage1 = {
      createCDPSession: vi.fn().mockResolvedValue(mockSlaveCdp1),
    } as unknown as import('puppeteer-core').Page;

    const slaveMap = new Map<string, import('puppeteer-core').Page>();
    slaveMap.set('slave-1', mockSlavePage1);

    await synchronizer.setMaster('master-p1', mockMasterPage, slaveMap);

    const result = await synchronizer.broadcastScroll(500);
    expect(result.success).toBe(true);
    expect(result.scrolledCount).toBe(2);
    expect(mockMasterCdp.send).toHaveBeenCalledWith('Runtime.evaluate', {
      expression: 'window.scrollBy({ top: 500, behavior: \'smooth\' })',
    });
  });

  it('reloads all browser windows simultaneously', async () => {
    const mockMasterCdp = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockMasterPage = {
      createCDPSession: vi.fn().mockResolvedValue(mockMasterCdp),
      exposeFunction: vi.fn().mockResolvedValue({}),
      evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
      evaluate: vi.fn().mockResolvedValue({}),
    } as unknown as import('puppeteer-core').Page;

    const mockSlaveCdp1 = {
      send: vi.fn().mockResolvedValue({}),
      detach: vi.fn().mockResolvedValue({}),
    };
    const mockSlavePage1 = {
      createCDPSession: vi.fn().mockResolvedValue(mockSlaveCdp1),
    } as unknown as import('puppeteer-core').Page;

    const slaveMap = new Map<string, import('puppeteer-core').Page>();
    slaveMap.set('slave-1', mockSlavePage1);

    await synchronizer.setMaster('master-p1', mockMasterPage, slaveMap);

    const result = await synchronizer.reloadAll();
    expect(result.success).toBe(true);
    expect(result.reloadedCount).toBe(2);
    expect(mockMasterCdp.send).toHaveBeenCalledWith('Page.reload', {});
  });
});
