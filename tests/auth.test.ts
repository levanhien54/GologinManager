import { describe, it, expect } from 'vitest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

describe('Authentication & JWT Utility', () => {
  const JWT_SECRET = 'super-secure-jwt-secret-key-1234567890';

  it('should hash and compare passwords securely with bcrypt', async () => {
    const plainPassword = 'MasterAdminPassword@2026';
    const salt = await bcrypt.genSalt(12);
    const hash = await bcrypt.hash(plainPassword, salt);

    expect(hash).toBeDefined();
    expect(hash).not.toBe(plainPassword);

    const isMatch = await bcrypt.compare(plainPassword, hash);
    expect(isMatch).toBe(true);

    const isWrong = await bcrypt.compare('WrongPassword', hash);
    expect(isWrong).toBe(false);
  });

  it('should sign and verify JWT tokens correctly', () => {
    const payload = {
      userId: 'user_123',
      username: 'lead_operator',
      role: 'OPERATOR',
    };

    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '15m' });
    expect(token).toBeDefined();

    const decoded = jwt.verify(token, JWT_SECRET);
    if (typeof decoded === 'string') throw new Error('Expected JWT payload object');
    expect(decoded.userId).toBe('user_123');
    expect(decoded.username).toBe('lead_operator');
    expect(decoded.role).toBe('OPERATOR');
  });
});
