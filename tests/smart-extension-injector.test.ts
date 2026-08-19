import { describe, it, expect, vi } from 'vitest';
import { SmartExtensionInjectorService } from '../src/desktop/main/services/smart-extension-injector.service';

describe('🧩 Smart Extension & Script Injector Service', () => {
  it('trả về mảng rỗng khi không có extension hợp lệ', async () => {
    const flags = await SmartExtensionInjectorService.resolveExtensionFlags(['/non/existent/path']);
    expect(flags).toEqual([]);
  });

  it('inject các đoạn mã preload script vào trang', async () => {
    const mockPage: any = {
      evaluateOnNewDocument: vi.fn().mockResolvedValue({}),
    };

    const scripts = [
      { id: 's1', name: 'Test Script', code: 'console.log("hello")', enabled: true },
      { id: 's2', name: 'Disabled Script', code: 'console.log("no")', enabled: false },
    ];

    await SmartExtensionInjectorService.injectPreloadScripts(mockPage, scripts);

    expect(mockPage.evaluateOnNewDocument).toHaveBeenCalledWith('console.log("hello")');
    expect(mockPage.evaluateOnNewDocument).not.toHaveBeenCalledWith('console.log("no")');
  });
});
