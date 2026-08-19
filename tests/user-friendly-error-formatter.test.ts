import { describe, it, expect } from 'vitest';
import { formatUserFriendlyError } from '../src/desktop/renderer/src/utils/error-formatter';

describe('💬 BỘ KIỂM THỬ CHUẨN HÓA THÔNG BÁO LỖI THÂN THIỆN (User-Friendly Error Formatter)', () => {

  describe('1. 🌐 Lỗi Mạng & Kết nối Gateway', () => {
    it('chuyển đổi lỗi ECONNREFUSED thành thông báo kiểm tra máy chủ Port 4000', () => {
      const err = new Error('connect ECONNREFUSED 127.0.0.1:4000');
      const msg = formatUserFriendlyError(err);
      expect(msg).toContain('Không thể kết nối tới Central Gateway Server');
      expect(msg).toContain('Port 4000');
    });

    it('chuyển đổi lỗi ETIMEDOUT thành thông báo hết thời gian chờ', () => {
      const err = { message: 'timeout of 5000ms exceeded', code: 'ETIMEDOUT' };
      const msg = formatUserFriendlyError(err);
      expect(msg).toContain('Hết thời gian chờ phản hồi từ máy chủ');
    });
  });

  describe('2. 🔒 Lỗi Tranh Chấp Khóa Phiên & Proxy', () => {
    it('chuyển đổi PROFILE_LOCKED thành thông báo đang được mở bởi nhân viên khác', () => {
      const err = { response: { data: { message: 'Profile is currently locked by another session', code: 'PROFILE_LOCKED' } } };
      const msg = formatUserFriendlyError(err);
      expect(msg).toContain('Profile này đang được mở bởi một nhân viên khác');
    });

    it('chuyển đổi PROFILE_FROZEN thành thông báo Admin đóng băng', () => {
      const err = { code: 'PROFILE_FROZEN', message: 'Profile locked by admin' };
      const msg = formatUserFriendlyError(err);
      expect(msg).toContain('đóng băng');
    });

    it('chuyển đổi PROXY_UNREACHABLE thành thông báo kiểm tra Proxy', () => {
      const err = new Error('PROXY_UNREACHABLE: Proxy gián đoạn hoặc không thể kết nối');
      const msg = formatUserFriendlyError(err);
      expect(msg).toContain('Proxy bị gián đoạn hoặc không thể kết nối');
    });
  });

  describe('3. 🛡️ Lỗi Phân Quyền RBAC & Giới Hạn Quota', () => {
    it('chuyển đổi CONCURRENT_LAUNCH_QUOTA_EXCEEDED thành thông báo đạt giới hạn profile mở cùng lúc', () => {
      const err = { response: { data: { code: 'CONCURRENT_LAUNCH_QUOTA_EXCEEDED', message: 'Quota exceeded' } } };
      const msg = formatUserFriendlyError(err);
      expect(msg).toContain('đạt số lượng Profile mở cùng lúc tối đa');
    });

    it('chuyển đổi OUTSIDE_WORKING_HOURS thành thông báo lịch làm việc', () => {
      const err = { code: 'OUTSIDE_WORKING_HOURS', message: 'Outside schedule' };
      const msg = formatUserFriendlyError(err);
      expect(msg).toContain('không nằm trong khung giờ làm việc');
    });

    it('chuyển đổi UNREGISTERED_DEVICE thành thông báo thiết bị Hardware ID', () => {
      const err = { message: 'UNREGISTERED_DEVICE: Machine not allowed' };
      const msg = formatUserFriendlyError(err);
      expect(msg).toContain('chưa được đăng ký trong danh sách thiết bị');
    });
  });

  describe('4. 🇻🇳 Bảo Tồn Thông Báo Tiếng Việt Tự Nhiên', () => {
    it('giữ nguyên văn bản tiếng Việt đã được format chuẩn', () => {
      const customVietnamese = 'Mật khẩu tài khoản TikTok đã bị đổi từ xa';
      const msg = formatUserFriendlyError(new Error(customVietnamese));
      expect(msg).toBe(customVietnamese);
    });
  });

});
