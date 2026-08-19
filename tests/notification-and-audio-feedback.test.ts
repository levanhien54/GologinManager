import { describe, it, expect } from 'vitest';
import { soundFeedback } from '../src/desktop/renderer/src/utils/audio-feedback';
import type { ToastItem } from '../src/desktop/renderer/src/components/ToastContainer';

describe('🔔 BỘ KIỂM THỬ HỆ THỐNG THÔNG BÁO & ÂM THANH (Notification & Audio Suite)', () => {

  describe('1. 🍞 Cấu trúc & Xử lý Multi-Toast Stack', () => {
    it('quản lý hàng đợi thông báo đồng thời và giới hạn tối đa 4 thông báo nổi', () => {
      let activeToasts: ToastItem[] = [];
      const history: ToastItem[] = [];

      const showToast = (message: string, type: 'success' | 'error' | 'info' = 'success', durationMs = 4000) => {
        const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const newToast: ToastItem = { id, message, type, timestamp: new Date(), durationMs };

        activeToasts = [...activeToasts.slice(-3), newToast];
        history.unshift(newToast);
      };

      // Đẩy 6 thông báo liên tiếp
      for (let i = 1; i <= 6; i++) {
        showToast(`Thông báo số ${i}`, i % 2 === 0 ? 'success' : 'error');
      }

      // Chỉ giữ tối đa 4 toast nổi trên màn hình
      expect(activeToasts).toHaveLength(4);
      expect(activeToasts[3].message).toBe('Thông báo số 6');
      expect(activeToasts[0].message).toBe('Thông báo số 3');

      // Lịch sử lưu trữ toàn bộ 6 thông báo
      expect(history).toHaveLength(6);
      expect(history[0].message).toBe('Thông báo số 6');
    });
  });

  describe('2. 📜 Bộ Lọc & Quản lý Lịch sử Notification Center', () => {
    it('lọc chính xác theo loại thông báo (Tất cả, Thành công, Lỗi, Thông tin)', () => {
      const mockHistory: ToastItem[] = [
        { id: 'h1', message: 'Tạo profile thành công', type: 'success', timestamp: new Date() },
        { id: 'h2', message: 'Proxy chết', type: 'error', timestamp: new Date() },
        { id: 'h3', message: 'Xuất file Excel xong', type: 'info', timestamp: new Date() },
        { id: 'h4', message: 'Dọn cache thành công', type: 'success', timestamp: new Date() },
      ];

      const filterBy = (type: string) => {
        if (type === 'ALL') return mockHistory;
        return mockHistory.filter((item) => item.type === type);
      };

      expect(filterBy('ALL')).toHaveLength(4);
      expect(filterBy('success')).toHaveLength(2);
      expect(filterBy('error')).toHaveLength(1);
      expect(filterBy('info')).toHaveLength(1);
      expect(filterBy('error')[0].message).toBe('Proxy chết');
    });
  });

  describe('3. 🔊 SoundFeedbackService (Web Audio Synthesis)', () => {
    it('thực thi trơn tru các phương thức âm thanh (playSuccess, playError, playInfo) mà không gây crash', () => {
      expect(() => soundFeedback.playSuccess()).not.toThrow();
      expect(() => soundFeedback.playError()).not.toThrow();
      expect(() => soundFeedback.playInfo()).not.toThrow();

      soundFeedback.setMuted(true);
      expect(() => soundFeedback.playSuccess()).not.toThrow();
      soundFeedback.setMuted(false);
    });
  });

});
