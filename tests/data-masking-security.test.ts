import { describe, it, expect } from 'vitest';

describe('🙈 Data Masking Security Logic (Mặt nạ bảo vệ Mật khẩu & 2FA Secret)', () => {
  function getRenderedCellContent(
    columnKey: string,
    profile: {
      accountPassword?: string | null;
      twoFactorSecret?: string | null;
      recoveryEmail?: string | null;
    },
    userRole?: 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'VIEWER'
  ): { isMasked: boolean; displayValue: string } {
    const isMaskedRole = userRole === 'OPERATOR' || userRole === 'VIEWER';

    switch (columnKey) {
      case 'accountPassword':
      case 'password':
        return isMaskedRole
          ? { isMasked: true, displayValue: '••••••••' }
          : { isMasked: false, displayValue: profile.accountPassword || '—' };

      case 'twoFactorSecret':
      case 'twoFactor':
        return isMaskedRole
          ? { isMasked: true, displayValue: '••••••••' }
          : { isMasked: false, displayValue: profile.twoFactorSecret || '—' };

      case 'recoveryEmail':
        return isMaskedRole
          ? { isMasked: true, displayValue: '••••••••' }
          : { isMasked: false, displayValue: profile.recoveryEmail || '—' };

      default:
        return { isMasked: false, displayValue: '—' };
    }
  }

  const sampleProfile = {
    accountPassword: 'SuperSecretPassword!@#123',
    twoFactorSecret: 'JBSWY3DPEHPK3PXP',
    recoveryEmail: 'recovery-boss@example.com',
  };

  it('OPERATOR: Luôn bị ẩn 100% mật khẩu, 2FA và recovery email dưới dạng mặt nạ ••••••••', () => {
    const pwd = getRenderedCellContent('password', sampleProfile, 'OPERATOR');
    expect(pwd.isMasked).toBe(true);
    expect(pwd.displayValue).toBe('••••••••');
    expect(pwd.displayValue).not.toContain('SuperSecretPassword');

    const twofa = getRenderedCellContent('twoFactorSecret', sampleProfile, 'OPERATOR');
    expect(twofa.isMasked).toBe(true);
    expect(twofa.displayValue).toBe('••••••••');
    expect(twofa.displayValue).not.toContain('JBSWY3DPEHPK3PXP');

    const email = getRenderedCellContent('recoveryEmail', sampleProfile, 'OPERATOR');
    expect(email.isMasked).toBe(true);
    expect(email.displayValue).toBe('••••••••');
    expect(email.displayValue).not.toContain('recovery-boss');
  });

  it('VIEWER: Luôn bị ẩn 100% mật khẩu và khóa 2FA', () => {
    const pwd = getRenderedCellContent('accountPassword', sampleProfile, 'VIEWER');
    expect(pwd.isMasked).toBe(true);
    expect(pwd.displayValue).toBe('••••••••');

    const twofa = getRenderedCellContent('twoFactor', sampleProfile, 'VIEWER');
    expect(twofa.isMasked).toBe(true);
    expect(twofa.displayValue).toBe('••••••••');
  });

  it('ADMIN & MANAGER: Được quyền xem toàn bộ nội dung mật khẩu và mã 2FA gốc', () => {
    const pwdAdmin = getRenderedCellContent('password', sampleProfile, 'ADMIN');
    expect(pwdAdmin.isMasked).toBe(false);
    expect(pwdAdmin.displayValue).toBe('SuperSecretPassword!@#123');

    const twofaManager = getRenderedCellContent('twoFactorSecret', sampleProfile, 'MANAGER');
    expect(twofaManager.isMasked).toBe(false);
    expect(twofaManager.displayValue).toBe('JBSWY3DPEHPK3PXP');
  });

  it('Xử lý an toàn khi Profile không có mật khẩu/2FA (hiển thị ký tự placeholder gạch ngang —)', () => {
    const emptyProfile = { accountPassword: null, twoFactorSecret: null, recoveryEmail: null };
    const res = getRenderedCellContent('password', emptyProfile, 'ADMIN');
    expect(res.displayValue).toBe('—');
  });
});
