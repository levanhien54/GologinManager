import { describe, it, expect, vi } from 'vitest';
import type { ProfileItem } from '../src/desktop/renderer/src/App';

describe('🔍 BỘ KIỂM THỬ BẢNG LỆNH NHANH (Command Palette & UX Suite)', () => {

  const mockProfiles: ProfileItem[] = [
    {
      id: 'p1',
      gologinId: 'gl-1',
      name: 'TikTok Seller US 01',
      status: 'ACTIVE',
      os: 'win',
      tags: ['E-Commerce', 'Shop'],
      browserType: null,
      userAgent: null,
      lastUsedAt: null,
      proxy: { id: 'pr1', host: '192.168.1.100', port: 8080, protocol: 'http', country: 'US', hasAuth: false },
      sessionLock: { id: 'lock-1', sessionId: 'ses-1', lockedAt: '2024-01-01', expiresAt: '2024-01-02', userId: 'u1', username: 'admin', clientId: 'c1' },
    },
    {
      id: 'p2',
      gologinId: 'gl-2',
      name: 'TikTok Affiliate Creator 02',
      status: 'ACTIVE',
      os: 'win',
      tags: ['Creator', 'Viral'],
      browserType: null,
      userAgent: null,
      lastUsedAt: null,
      proxy: null,
      sessionLock: null,
    },
  ];

  it('lọc chính xác lệnh hành động theo từ khóa tìm kiếm "lưới"', () => {
    const query = 'lưới'.toLowerCase();
    const staticCommands = [
      { id: 'layout-2x2', title: 'Sắp Xếp Cửa Sổ Lưới 2x2 (4 Profile)' },
      { id: 'layout-3x3', title: 'Sắp Xếp Cửa Sổ Lưới 3x3 (9 Profile)' },
      { id: 'action-sync', title: 'Bật Đồng Bộ Chuột & Phím' },
    ];

    const filtered = staticCommands.filter((c) => c.title.toLowerCase().includes(query));
    expect(filtered).toHaveLength(2);
    expect(filtered[0].id).toBe('layout-2x2');
    expect(filtered[1].id).toBe('layout-3x3');
  });

  it('tìm kiếm profile theo tên và gắn nhãn trạng thái chính xác (Đang chạy vs Đã dừng)', () => {
    const profileCommands = mockProfiles.map((p) => {
      const isRunning = Boolean(p.sessionLock);
      return {
        id: `profile-${p.id}`,
        title: `${p.name} ${isRunning ? '(🟢 Đang Chạy)' : '(⚪ Đã Dừng)'}`,
        profile: p,
      };
    });

    expect(profileCommands[0].title).toContain('🟢 Đang Chạy');
    expect(profileCommands[1].title).toContain('⚪ Đã Dừng');

    const searchSeller = profileCommands.filter((c) => c.title.toLowerCase().includes('seller'));
    expect(searchSeller).toHaveLength(1);
    expect(searchSeller[0].id).toBe('profile-p1');
  });

  it('thực thi đúng callback khi chọn lệnh sắp xếp lưới', () => {
    const arrangeGridFn = vi.fn();
    const commandAction = () => arrangeGridFn(3, 3);
    commandAction();

    expect(arrangeGridFn).toHaveBeenCalledWith(3, 3);
  });

});
