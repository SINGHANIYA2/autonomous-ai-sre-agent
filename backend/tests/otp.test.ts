import { describe, it, expect } from 'vitest';
import { generateOtpCode, hashOtpCode, verifyOtpHash } from '../src/shared/mailer';

describe('Email OTP Generation & Constant-Time Verification', () => {
  it('generates 6-digit numeric OTP codes', () => {
    const code = generateOtpCode();
    expect(code).toMatch(/^\d{6}$/);
  });

  it('verifies matching OTP hashes and rejects mismatches', () => {
    const code = '482910';
    const hash = hashOtpCode(code, 'user-123');
    expect(verifyOtpHash('482910', 'user-123', hash)).toBe(true);
    expect(verifyOtpHash('000000', 'user-123', hash)).toBe(false);
    expect(verifyOtpHash('482910', 'other-user', hash)).toBe(false);
  });
});
