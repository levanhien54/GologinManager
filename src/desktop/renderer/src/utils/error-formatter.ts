/**
 * Bộ chuyển đổi & chuẩn hóa thông báo lỗi thông minh (Intelligent User-Friendly Error Formatter)
 * Chuyển các mã lỗi kỹ thuật / HTTP Status / Axios Response sang thông báo tiếng Việt dễ hiểu và có hướng dẫn hành động.
 */

interface CustomErrorObject {
  message?: unknown;
  error?: unknown;
  code?: unknown;
  reason?: unknown;
  response?: {
    data?: {
      message?: unknown;
      error?: unknown;
      code?: unknown;
      reasons?: unknown;
    };
    status?: number;
  };
}

export function formatUserFriendlyError(error: unknown, fallbackMessage = 'Đã xảy ra lỗi không xác định'): string {
  if (!error) return fallbackMessage;

  let rawMessage = '';
  let rawCode = '';

  if (typeof error === 'string') {
    rawMessage = error;
  } else if (typeof error === 'object' && error !== null) {
    const err = error as CustomErrorObject;

    // 1. Trích xuất từ Axios response data nếu có
    const respData = err.response?.data;
    if (respData) {
      if (typeof respData.message === 'string') rawMessage = respData.message;
      else if (typeof respData.error === 'string') rawMessage = respData.error;
      if (typeof respData.code === 'string') rawCode = respData.code;
    }

    // 2. Trích xuất trực tiếp từ Error object
    if (!rawMessage) {
      if (typeof err.message === 'string') rawMessage = err.message;
      else if (typeof err.error === 'string') rawMessage = err.error;
      else if (typeof err.reason === 'string') rawMessage = err.reason;
    }
    if (!rawCode && typeof err.code === 'string') {
      rawCode = err.code;
    }
  }

  const combined = `${rawCode} ${rawMessage}`.trim();

  // ─── 1. CÁC MÃ LỖI KẾT NỐI MẠNG & GATEWAY ──────────────────
  if (/ECONNREFUSED|ERR_CONNECTION_REFUSED/i.test(combined)) {
    return '❌ Không thể kết nối tới Central Gateway Server. Vui lòng kiểm tra máy chủ đã bật chưa (Port 4000).';
  }
  if (/ETIMEDOUT|timeout of .* exceeded|Hết thời gian chờ/i.test(combined)) {
    return '⏱️ Hết thời gian chờ phản hồi từ máy chủ (Timeout). Vui lòng kiểm tra lại kết nối mạng.';
  }
  if (/Network Error|Failed to fetch/i.test(combined)) {
    return '🌐 Mất kết nối mạng hoặc Gateway Server không phản hồi.';
  }

  // ─── 2. CÁC MÃ LỖI KHÓA PHIÊN & TRẠNG THÁI PROFILE ────────
  if (/PROFILE_LOCKED|is currently locked/i.test(combined)) {
    return '🔒 Profile này đang được mở bởi một nhân viên khác. Vui lòng đợi hoặc liên hệ Admin để mở khóa.';
  }
  if (/PROFILE_FROZEN|đóng băng/i.test(combined)) {
    return '❄️ Profile này đã bị Admin đóng băng. Bạn không có quyền mở hồ sơ này.';
  }
  if (/PROFILE_UNAVAILABLE/i.test(combined)) {
    return '⚠️ Profile này hiện không khả dụng (Đang bảo trì hoặc có lỗi cấu hình).';
  }
  if (/PROFILE_NOT_FOUND|không tìm thấy profile/i.test(combined)) {
    return '🔍 Không tìm thấy dữ liệu Profile này trong cơ sở dữ liệu hệ thống.';
  }
  if (/PROXY_UNREACHABLE|Proxy gián đoạn|Invalid proxy/i.test(combined)) {
    return '🔌 Proxy bị gián đoạn hoặc không thể kết nối (Timeout). Vui lòng kiểm tra lại IP/Port của Proxy.';
  }
  if (/NO_HEALTHY_PROXY|không tìm thấy proxy sống/i.test(combined)) {
    return '🔴 Đã hết Proxy còn hoạt động trong hệ thống. Vui lòng nạp thêm Proxy mới.';
  }

  // ─── 3. CÁC MÃ LỖI PHÂN QUYỀN RBAC & CHÍNH SÁCH BẢO MẬT ───
  if (/CONCURRENT_LAUNCH_QUOTA_EXCEEDED|đạt giới hạn tối đa/i.test(combined)) {
    return '📊 Bạn đã đạt số lượng Profile mở cùng lúc tối đa được cấp phép. Vui lòng đóng bớt profile cũ.';
  }
  if (/OUTSIDE_WORKING_HOURS|lịch làm việc/i.test(combined)) {
    return '⏰ Hiện tại không nằm trong khung giờ làm việc được phép mở Profile của bạn.';
  }
  if (/PERMISSION_EXPIRED|hết hạn/i.test(combined)) {
    return '⌛ Quyền truy cập Profile này của bạn đã hết hạn.';
  }
  if (/UNREGISTERED_DEVICE|thiết bị/i.test(combined)) {
    return '💻 Máy tính này chưa được đăng ký trong danh sách thiết bị được phép của bạn (Hardware ID).';
  }
  if (/IP_NOT_ALLOWED|IP Whitelist/i.test(combined)) {
    return '🛡️ Địa chỉ IP của bạn không nằm trong danh sách mạng được phép truy cập (IP Whitelist).';
  }
  if (/PROFILE_FORBIDDEN|Viewers cannot launch|không có quyền/i.test(combined)) {
    return '🚫 Tài khoản của bạn không có quyền thực hiện hành động này.';
  }

  // ─── 4. CÁC MÃ LỖI XÁC THỰC & ĐĂNG NHẬP ───────────────────
  if (/INVALID_CREDENTIALS|sai tên đăng nhập|mật khẩu không đúng/i.test(combined)) {
    return '🔑 Tên đăng nhập hoặc mật khẩu không chính xác.';
  }
  if (/USER_INACTIVE|vô hiệu hóa/i.test(combined)) {
    return '⛔ Tài khoản người dùng đã bị vô hiệu hóa bởi Quản trị viên.';
  }

  // ─── 5. NẾU ĐÃ LÀ THÔNG BÁO TIẾNG VIỆT TỰ NHIÊN ───────────
  if (rawMessage && rawMessage.length > 0 && !/^[A-Z0-9_]+$/.test(rawMessage)) {
    return rawMessage;
  }

  return fallbackMessage;
}
