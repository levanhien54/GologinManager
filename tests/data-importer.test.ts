import { describe, it, expect } from 'vitest';
import { DataImportExportUtil } from '../src/shared/utils/data-importer';

describe('Data Import / Export Utility', () => {
  it('should parse multi-format proxy strings correctly', () => {
    const rawText = `
      103.152.112.25:8080:user1:pass1:US
      198.51.100.42:3128
      socks5://usr_special:pwd_123@172.67.180.12:1080
      http://proxy.node.io:8000
    `;

    const proxies = DataImportExportUtil.parseProxiesText(rawText);
    expect(proxies).toHaveLength(4);

    expect(proxies[0].host).toBe('103.152.112.25');
    expect(proxies[0].port).toBe(8080);
    expect(proxies[0].username).toBe('user1');
    expect(proxies[0].password).toBe('pass1');
    expect(proxies[0].country).toBe('US');

    expect(proxies[1].host).toBe('198.51.100.42');
    expect(proxies[1].port).toBe(3128);
    expect(proxies[1].username).toBeUndefined();

    expect(proxies[2].protocol).toBe('SOCKS5');
    expect(proxies[2].host).toBe('172.67.180.12');
    expect(proxies[2].port).toBe(1080);
    expect(proxies[2].username).toBe('usr_special');
    expect(proxies[2].password).toBe('pwd_123');

    expect(proxies[3].protocol).toBe('HTTP');
    expect(proxies[3].host).toBe('proxy.node.io');
    expect(proxies[3].port).toBe(8000);
  });

  it('should reject invalid proxy lines gracefully', () => {
    expect(() => DataImportExportUtil.parseProxiesText('invalid-proxy-without-port')).toThrow();
    expect(() => DataImportExportUtil.parseProxiesText('10.0.0.1:999999')).toThrow();
  });

  it('should generate valid Excel buffer for profiles', async () => {
    const mockProfiles = [
      {
        id: 'p1',
        name: 'Profile Test 1',
        status: 'ACTIVE',
        tags: ['E-Commerce', 'VN'],
      },
    ];

    const buffer = await DataImportExportUtil.exportProfilesToExcel(mockProfiles);
    expect(buffer).toBeDefined();
    expect(buffer.byteLength).toBeGreaterThan(1000); // Valid XLSX file
  });
});
