import crypto from 'crypto';

export interface EncryptedPayload {
  ciphertext: string;
  keyVersion: string;
}

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;

export function encryptSecret(
  plaintext: string,
  keys: Record<string, Buffer>,
  activeKeyVersion: string
): EncryptedPayload {
  const key = keys[activeKeyVersion];
  if (!key || key.length !== 32) {
    throw new Error(`Invalid or missing encryption key for version "${activeKeyVersion}"`);
  }

  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  // Format: base64(iv):base64(authTag):base64(ciphertext)
  const packed = `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
  return { ciphertext: packed, keyVersion: activeKeyVersion };
}

export function decryptSecret(
  packed: string,
  keyVersion: string,
  keys: Record<string, Buffer>
): string {
  const key = keys[keyVersion];
  if (!key || key.length !== 32) {
    throw new Error(`Decryption key not found for version "${keyVersion}"`);
  }

  const parts = packed.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted secret payload');
  }

  const iv = Buffer.from(parts[0], 'base64');
  const authTag = Buffer.from(parts[1], 'base64');
  const encrypted = Buffer.from(parts[2], 'base64');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function reEncryptSecret(
  packed: string,
  oldKeyVersion: string,
  newKeyVersion: string,
  keys: Record<string, Buffer>
): EncryptedPayload {
  const plaintext = decryptSecret(packed, oldKeyVersion, keys);
  return encryptSecret(plaintext, keys, newKeyVersion);
}

export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}
