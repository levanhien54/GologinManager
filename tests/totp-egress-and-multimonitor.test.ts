import { describe, it, expect } from 'vitest';
import { TotpGeneratorService } from '../src/desktop/main/services/totp-generator.service';
import { WindowGridLayoutService } from '../src/desktop/main/services/window-grid-layout.service';

describe('🔑 BỘ KIỂM THỬ 2FA TOTP, EGRESS IP & ĐA MÀN HÌNH (Pro Suite Polish)', () => {

  describe('1. 🔑 TotpGeneratorService (Tạo mã 2FA TOTP RFC 6238)', () => {
    it('tính toán chính xác mã 6 chữ số từ Secret Base32 chuẩn', () => {
      // Secret chuẩn RFC (JBSWY3DPEHPK3PXP = "Hello!\xde\xad\xbe\xef")
      const secret = 'JBSWY3DPEHPK3PXP';
      const result = TotpGeneratorService.generateTotp(secret);

      expect(result.code).toHaveLength(6);
      expect(/^\d{6}$/.test(result.code)).toBe(true);
      expect(result.remainingSeconds).toBeGreaterThanOrEqual(1);
      expect(result.remainingSeconds).toBeLessThanOrEqual(30);
    });

    it('tự động làm sạch khoảng trắng và dấu gạch nối trong Secret', () => {
      const formattedSecret = 'jbsw y3dp-ehpk 3pxp';
      const result = TotpGeneratorService.generateTotp(formattedSecret);

      expect(result.code).toHaveLength(6);
      expect(/^\d{6}$/.test(result.code)).toBe(true);
    });

    it('báo lỗi rõ ràng khi truyền vào secret rỗng', () => {
      expect(() => TotpGeneratorService.generateTotp('')).toThrow('Secret 2FA không hợp lệ');
    });
  });

  describe('2. 🖥️ WindowGridLayoutService (Hỗ trợ Đa Màn Hình Multi-Monitor)', () => {
    it('chia lưới 2x2 chính xác trên Màn hình phụ (Secondary Monitor: x=1920, y=0, w=1920, h=1080)', () => {
      const secondaryDisplay = { x: 1920, y: 0, width: 1920, height: 1040 };
      const profileIds = ['p1', 'p2', 'p3', 'p4'];

      const slots = WindowGridLayoutService.calculateGridSlots(profileIds, secondaryDisplay, '2x2', 0);

      expect(slots).toHaveLength(4);
      // Slot 1 (Top-Left màn hình phụ)
      expect(slots[0].left).toBe(1920);
      expect(slots[0].top).toBe(0);

      // Slot 2 (Top-Right màn hình phụ)
      expect(slots[1].left).toBe(1920 + 960);
      expect(slots[1].top).toBe(0);

      // Slot 3 (Bottom-Left màn hình phụ)
      expect(slots[2].left).toBe(1920);
      expect(slots[2].top).toBe(520);

      // Slot 4 (Bottom-Right màn hình phụ)
      expect(slots[3].left).toBe(1920 + 960);
      expect(slots[3].top).toBe(520);
    });
  });

});
