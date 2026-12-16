import { describe, it, expect } from 'vitest';
import { encryptSecret, decryptSecret, reEncryptSecret } from '../src/shared/crypto';

const KEYS: Record<string, Buffer> = {
  v1: Buffer.from('a'.repeat(64), 'hex'),
  v2: Buffer.from('b'.repeat(64), 'hex'),
};

describe('AES-256-GCM Key-Versioned Encryption', () => {
  it('encrypts and decrypts a secret with the active key version', () => {
    const encrypted = encryptSecret('super-secret-token', KEYS, 'v1');
    expect(encrypted.keyVersion).toBe('v1');
    expect(encrypted.ciphertext).not.toContain('super-secret-token');

    const decrypted = decryptSecret(encrypted.ciphertext, encrypted.keyVersion, KEYS);
    expect(decrypted).toBe('super-secret-token');
  });

  it('rotates a secret from v1 to v2 cleanly', () => {
    const encryptedV1 = encryptSecret('api-key-123', KEYS, 'v1');
    const rotatedV2 = reEncryptSecret(encryptedV1.ciphertext, 'v1', 'v2', KEYS);

    expect(rotatedV2.keyVersion).toBe('v2');
    expect(decryptSecret(rotatedV2.ciphertext, 'v2', KEYS)).toBe('api-key-123');
  });

  it('throws when decrypting with the wrong key version or tampered ciphertext', () => {
    const encrypted = encryptSecret('secret', KEYS, 'v1');
    expect(() => decryptSecret(encrypted.ciphertext, 'v2', KEYS)).toThrow();

    const parts = encrypted.ciphertext.split(':');
    parts[2] = Buffer.from('tampered').toString('base64');
    expect(() => decryptSecret(parts.join(':'), 'v1', KEYS)).toThrow();
  });
});
