import { describe, it, expect } from 'vitest';
import { validateIntegrationUrl, isBlockedIpAddress } from '../src/shared/ssrf';

describe('SSRF Protection & Endpoint Validation', () => {
  it('blocks cloud metadata, private RFC1918, and loopback IPs', () => {
    expect(isBlockedIpAddress('169.254.169.254')).toBe(true);
    expect(isBlockedIpAddress('10.0.0.5')).toBe(true);
    expect(isBlockedIpAddress('172.16.0.10')).toBe(true);
    expect(isBlockedIpAddress('192.168.1.1')).toBe(true);
    expect(isBlockedIpAddress('127.0.0.1')).toBe(true);
    expect(isBlockedIpAddress('::1')).toBe(true);
    expect(isBlockedIpAddress('8.8.8.8')).toBe(false);
  });

  it('rejects non-HTTP schemes, embedded credentials, and blocked IPs', async () => {
    await expect(validateIntegrationUrl('file:///etc/passwd')).rejects.toThrow();
    await expect(validateIntegrationUrl('http://user:pass@example.com')).rejects.toThrow();
    await expect(validateIntegrationUrl('http://169.254.169.254/latest/meta-data')).rejects.toThrow();
    await expect(validateIntegrationUrl('http://10.0.0.1:9090')).rejects.toThrow();
    await expect(validateIntegrationUrl('http://127.0.0.1:9090')).rejects.toThrow();
  });

  it('allows explicitly allowlisted local demo hosts', async () => {
    const url = await validateIntegrationUrl('http://prometheus:9090/-/healthy', {
      allowedLocalHosts: ['prometheus', 'localhost'],
    });
    expect(url.hostname).toBe('prometheus');
  });
});
