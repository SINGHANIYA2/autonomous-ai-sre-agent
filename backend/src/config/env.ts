import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BACKEND_PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379/0'),
  JWT_ACCESS_SECRET: z.string().min(16),
  JWT_REFRESH_SECRET: z.string().min(16),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  ACTIVE_KEY_VERSION: z.string().min(1).default('v1'),
  ENCRYPTION_KEYS_JSON: z.string().min(2),
  SSRF_ALLOWED_LOCAL_HOSTS: z.string().default(''),
  AI_ENGINE_URL: z.string().url().default('http://localhost:8000'),
  AI_ENGINE_INTERNAL_TOKEN: z.string().default('dev-internal-token'),
  REMEDIATION_EXECUTOR_URL: z.string().url().default('http://localhost:8080'),
  REMEDIATION_EXECUTOR_TOKEN: z.string().default('change_me_internal_executor_token'),
  EXECUTOR_SIGNING_SECRET: z.string().default('change_me_hmac_signing_secret'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration');
}

function parseEncryptionKeys(rawJson: string): Record<string, Buffer> {
  const obj = JSON.parse(rawJson) as Record<string, string>;
  const keys: Record<string, Buffer> = {};
  for (const [version, hexKey] of Object.entries(obj)) {
    if (!/^[0-9a-fA-F]{64}$/.test(hexKey)) {
      throw new Error(`Encryption key for version "${version}" must be a 64-character hex string (32 bytes).`);
    }
    keys[version] = Buffer.from(hexKey, 'hex');
  }
  return keys;
}

const encryptionKeys = parseEncryptionKeys(parsed.data.ENCRYPTION_KEYS_JSON);
if (!encryptionKeys[parsed.data.ACTIVE_KEY_VERSION]) {
  throw new Error(`ACTIVE_KEY_VERSION "${parsed.data.ACTIVE_KEY_VERSION}" not found in ENCRYPTION_KEYS_JSON.`);
}

export const env = {
  ...parsed.data,
  encryptionKeys,
  ssrfAllowedLocalHosts: parsed.data.SSRF_ALLOWED_LOCAL_HOSTS
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
};
