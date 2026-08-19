import crypto from 'node:crypto';

/**
 * TOTP Generator (RFC 6238 & RFC 4226)
 * Thuần Node.js Crypto, không cần thư viện ngoài.
 */
export class TotpGeneratorService {
  /**
   * Giải mã Base32 sang Buffer
   */
  public static base32ToBuffer(base32: string): Buffer {
    const cleanBase32 = base32.replace(/[\s=-]/g, '').toUpperCase();
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = '';

    for (let i = 0; i < cleanBase32.length; i++) {
      const val = alphabet.indexOf(cleanBase32.charAt(i));
      if (val === -1) continue;
      bits += val.toString(2).padStart(5, '0');
    }

    const bytes: number[] = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) {
      bytes.push(parseInt(bits.substring(i, i + 8), 2));
    }

    return Buffer.from(bytes);
  }

  /**
   * Tính mã 6 chữ số TOTP hiện tại và số giây còn hiệu lực
   */
  public static generateTotp(secret: string, timeStepSeconds = 30): { code: string; remainingSeconds: number } {
    if (!secret || !secret.trim()) {
      throw new Error('Secret 2FA không hợp lệ hoặc để trống');
    }

    const key = this.base32ToBuffer(secret);
    if (key.length === 0) {
      throw new Error('Secret 2FA Base32 không đúng định dạng');
    }

    const epochSeconds = Math.floor(Date.now() / 1000);
    const counter = Math.floor(epochSeconds / timeStepSeconds);
    const remainingSeconds = timeStepSeconds - (epochSeconds % timeStepSeconds);

    const counterBuffer = Buffer.alloc(8);
    counterBuffer.writeBigUInt64BE(BigInt(counter), 0);

    const hmac = crypto.createHmac('sha1', key);
    hmac.update(counterBuffer);
    const digest = hmac.digest();

    const offset = digest[digest.length - 1] & 0x0f;
    const binaryCode =
      ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);

    const otp = binaryCode % 1000000;
    const code = otp.toString().padStart(6, '0');

    return { code, remainingSeconds };
  }
}
