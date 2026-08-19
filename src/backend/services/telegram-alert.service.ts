import axios from 'axios';

export interface TelegramConfig {
  botToken?: string;
  chatId?: string;
  enabled?: boolean;
}

export class TelegramAlertService {
  private static getConfig(): TelegramConfig {
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID;
    return {
      botToken,
      chatId,
      enabled: Boolean(botToken && chatId),
    };
  }

  static async sendMessage(text: string): Promise<boolean> {
    const config = this.getConfig();
    if (!config.enabled || !config.botToken || !config.chatId) {
      return false;
    }

    try {
      await axios.post(
        `https://api.telegram.org/bot${config.botToken}/sendMessage`,
        {
          chat_id: config.chatId,
          text,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
        },
        { timeout: 8_000 },
      );
      return true;
    } catch (error: unknown) {
      console.warn('[TelegramAlert] Failed to send telegram notification:', error instanceof Error ? error.message : 'Unknown error');
      return false;
    }
  }

  static async notifyViolation(profileName: string, violationCount: number, country?: string | null): Promise<boolean> {
    const msg = [
      `⚠️ <b>CẢNH BÁO VI PHẠM TIKTOK</b>`,
      `━━━━━━━━━━━━━━━━━━━`,
      `📌 <b>Profile:</b> <code>${profileName}</code>`,
      `🚩 <b>Số gậy vi phạm (VVP):</b> <b>${violationCount}</b>`,
      `🌐 <b>Quốc gia:</b> ${country || 'US'}`,
      `⏰ <b>Thời gian:</b> ${new Date().toLocaleString('vi-VN')}`,
    ].join('\n');
    return this.sendMessage(msg);
  }

  static async notifyBalanceMilestone(profileName: string, balance: number, earned: number): Promise<boolean> {
    const msg = [
      `💰 <b>CẬP NHẬT DOANH THU TIKTOK</b>`,
      `━━━━━━━━━━━━━━━━━━━`,
      `📌 <b>Profile:</b> <code>${profileName}</code>`,
      `💵 <b>Số dư hiện tại ($Balance):</b> <b>$${balance.toFixed(2)}</b>`,
      `📈 <b>Tổng doanh thu ($Earned):</b> $${earned.toFixed(2)}`,
      `⏰ <b>Thời gian:</b> ${new Date().toLocaleString('vi-VN')}`,
    ].join('\n');
    return this.sendMessage(msg);
  }

  static async notifyCheckpoint(profileName: string, reason?: string): Promise<boolean> {
    const msg = [
      `🚨 <b>TÀI KHOẢN DÍNH CHECKPOINT / DIE COOKIE</b>`,
      `━━━━━━━━━━━━━━━━━━━`,
      `📌 <b>Profile:</b> <code>${profileName}</code>`,
      `❌ <b>Trạng thái:</b> Cần đăng nhập lại hoặc kháng nghị`,
      ...(reason ? [`📝 <b>Chi tiết:</b> ${reason}`] : []),
      `⏰ <b>Thời gian:</b> ${new Date().toLocaleString('vi-VN')}`,
    ].join('\n');
    return this.sendMessage(msg);
  }

  static async notifyProxyFailover(profileName: string, oldProxy: string, newProxy: string): Promise<boolean> {
    const msg = [
      `🔄 <b>TỰ ĐỘNG ĐỔI PROXY DỰ PHÒNG</b>`,
      `━━━━━━━━━━━━━━━━━━━`,
      `📌 <b>Profile:</b> <code>${profileName}</code>`,
      `🔴 <b>Proxy cũ:</b> <code>${oldProxy}</code> (Mất kết nối)`,
      `🟢 <b>Proxy mới:</b> <code>${newProxy}</code>`,
      `⏰ <b>Thời gian:</b> ${new Date().toLocaleString('vi-VN')}`,
    ].join('\n');
    return this.sendMessage(msg);
  }
}
