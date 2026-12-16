import dns from 'dns/promises';
import net from 'net';
import { ValidationError } from './errors';

export interface SsrfValidationOptions {
  allowedLocalHosts?: string[];
}

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, octet) => ((acc << 8) + parseInt(octet, 10)) >>> 0, 0);
}

function isBlockedIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  const inRange = (cidrBase: string, prefix: number): boolean => {
    const base = ipv4ToInt(cidrBase);
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    return (n & mask) === (base & mask);
  };

  return (
    inRange('0.0.0.0', 8) ||       // Current network
    inRange('10.0.0.0', 8) ||      // Private RFC1918
    inRange('100.64.0.0', 10) ||   // Carrier-grade NAT
    inRange('127.0.0.0', 8) ||     // Loopback
    inRange('169.254.0.0', 16) ||  // Link-local & Cloud metadata (169.254.169.254)
    inRange('172.16.0.0', 12) ||   // Private RFC1918
    inRange('192.0.0.0', 24) ||    // IETF Protocol Assignments
    inRange('192.168.0.0', 16) ||  // Private RFC1918
    inRange('198.18.0.0', 15) ||   // Benchmarking
    inRange('224.0.0.0', 4) ||     // Multicast
    inRange('240.0.0.0', 4)        // Reserved
  );
}

function isBlockedIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice(7);
    if (net.isIPv4(v4)) return isBlockedIpv4(v4);
  }
  // fc00::/7 (Unique local), fe80::/10 (Link-local), ff00::/8 (Multicast)
  if (
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe8') ||
    normalized.startsWith('fe9') ||
    normalized.startsWith('fea') ||
    normalized.startsWith('feb') ||
    normalized.startsWith('ff')
  ) {
    return true;
  }
  return false;
}

export function isBlockedIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return isBlockedIpv4(ip);
  if (net.isIPv6(ip)) return isBlockedIpv6(ip);
  return true;
}

export async function validateIntegrationUrl(
  rawUrl: string,
  options: SsrfValidationOptions = {}
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ValidationError('Invalid integration URL format');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ValidationError('Only http:// and https:// URLs are permitted');
  }

  if (parsed.username || parsed.password) {
    throw new ValidationError('Credentials embedded in URL are not permitted');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    throw new ValidationError('URL hostname is required');
  }

  const allowedLocal = (options.allowedLocalHosts ?? []).map((h) => h.toLowerCase());
  const isExplicitlyAllowedLocal = allowedLocal.includes(hostname);

  if (net.isIP(hostname)) {
    if (!isExplicitlyAllowedLocal && isBlockedIpAddress(hostname)) {
      throw new ValidationError(`Target IP address "${hostname}" is blocked by SSRF policy`);
    }
    return parsed;
  }

  if (isExplicitlyAllowedLocal) {
    return parsed;
  }

  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new ValidationError(`Target hostname "${hostname}" is blocked by SSRF policy`);
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    throw new ValidationError(`Unable to resolve hostname "${hostname}"`);
  }

  if (!resolved.length) {
    throw new ValidationError(`No DNS records found for "${hostname}"`);
  }

  for (const record of resolved) {
    if (isBlockedIpAddress(record.address)) {
      throw new ValidationError(
        `Hostname "${hostname}" resolved to blocked IP "${record.address}"`
      );
    }
  }

  return parsed;
}

export async function safeProbeEndpoint(
  rawUrl: string,
  options: SsrfValidationOptions & {
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
  } = {}
): Promise<{ status: number; ok: boolean; bodySnippet: string }> {
  const url = await validateIntegrationUrl(rawUrl, options);
  const timeoutMs = options.timeoutMs ?? 5000;
  const maxBytes = options.maxBytes ?? 64 * 1024;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: options.headers,
      redirect: 'error',
      signal: controller.signal,
    });

    const reader = response.body?.getReader();
    let received = 0;
    const chunks: Uint8Array[] = [];

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > maxBytes) {
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }

    const bodySnippet = Buffer.concat(chunks).toString('utf8').slice(0, 500);
    return { status: response.status, ok: response.ok, bodySnippet };
  } finally {
    clearTimeout(timer);
  }
}
