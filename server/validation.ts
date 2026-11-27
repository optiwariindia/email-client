import dns from 'dns/promises';
import net from 'net';
import type { EmailAddress } from '../shared/types.ts';

export function containsNoSqlOperator(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || value === undefined) return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsNoSqlOperator(item, depth + 1));
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (k.startsWith('$') || k.includes('.')) {
        // Allow dot keys only when clearly not a query operator inside safe nested email objects
        if (k.startsWith('$')) return true;
      }
      if (containsNoSqlOperator(v, depth + 1)) return true;
    }
  }
  return false;
}

export function asString(value: unknown, maxLength = 4096): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function asPort(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1 || num > 65535) return fallback;
  return num;
}

export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isValidEmail(address: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address);
}

export function parseEmailAddresses(input: unknown): EmailAddress[] {
  if (Array.isArray(input)) {
    const result: EmailAddress[] = [];
    for (const item of input) {
      if (typeof item === 'string') {
        const cleaned = item.trim();
        if (isValidEmail(cleaned)) {
          result.push({ address: cleaned });
        }
      } else if (item && typeof item === 'object') {
        const obj = item as { name?: unknown; address?: unknown };
        const address = asString(obj.address, 254);
        const name = asString(obj.name, 120);
        if (isValidEmail(address)) {
          result.push(name ? { name, address } : { address });
        }
      }
    }
    return result;
  }
  if (typeof input === 'string') {
    return input
      .split(/[,;]+/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part): EmailAddress | null => {
        const match = part.match(/^(.+?)\s*<([^<>]+)>$/);
        if (match) {
          const name = match[1].replace(/^["']|["']$/g, '').trim();
          const address = match[2].trim();
          return isValidEmail(address) ? { name, address } : null;
        }
        return isValidEmail(part) ? { address: part } : null;
      })
      .filter((x): x is EmailAddress => x !== null);
  }
  return [];
}

function isMetadataOrLinkLocalIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '0.0.0.0' || lower === '::' || lower.startsWith('fe80:')) return true;
  if (lower.startsWith('169.254.')) return true;
  if (lower.startsWith('::ffff:169.254.') || lower.startsWith('::ffff:0.0.0.0')) return true;
  return false;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  const normalized = lower.startsWith('::ffff:') ? lower.slice(7) : lower;
  if (normalized === '::1' || normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true;
  }
  if (net.isIPv4(normalized)) {
    const [a, b] = normalized.split('.').map(Number);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export async function validateMailHost(
  host: string,
  port: number
): Promise<{ ok: boolean; error?: string }> {
  const cleanHost = host.trim().toLowerCase();
  if (!cleanHost || cleanHost.length > 253) {
    return { ok: false, error: 'Invalid mail server hostname.' };
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: 'Port must be between 1 and 65535.' };
  }
  if (/[^a-z0-9.\-:\[\]]/.test(cleanHost)) {
    return { ok: false, error: 'Hostname contains invalid characters.' };
  }

  // Always block cloud metadata hostnames
  if (
    cleanHost === 'metadata.google.internal' ||
    cleanHost === 'metadata' ||
    cleanHost === '169.254.169.254'
  ) {
    return { ok: false, error: 'Restricted host address is not permitted.' };
  }

  const allowPrivate = process.env.ALLOW_PRIVATE_MAIL_HOSTS === 'true';

  if (net.isIP(cleanHost)) {
    if (isMetadataOrLinkLocalIp(cleanHost)) {
      return { ok: false, error: 'Link-local or metadata IP addresses are blocked.' };
    }
    if (!allowPrivate && isPrivateOrLoopbackIp(cleanHost)) {
      return {
        ok: false,
        error:
          'Private or loopback mail hosts require ALLOW_PRIVATE_MAIL_HOSTS=true (enabled automatically in Docker Compose).',
      };
    }
    return { ok: true };
  }

  if (!allowPrivate && (cleanHost === 'localhost' || cleanHost.endsWith('.local'))) {
    return {
      ok: false,
      error:
        'Localhost mail servers require ALLOW_PRIVATE_MAIL_HOSTS=true (enabled automatically in Docker Compose).',
    };
  }

  try {
    const records = await dns.lookup(cleanHost, { all: true });
    for (const rec of records) {
      if (isMetadataOrLinkLocalIp(rec.address)) {
        return { ok: false, error: 'Hostname resolves to a blocked link-local address.' };
      }
      if (!allowPrivate && isPrivateOrLoopbackIp(rec.address)) {
        return {
          ok: false,
          error:
            'Hostname resolves to a private network address. Set ALLOW_PRIVATE_MAIL_HOSTS=true for self-hosted internal mail servers.',
        };
      }
    }
  } catch {
    // Allow DNS errors to surface naturally during actual connect test with clear message
    return { ok: true };
  }

  return { ok: true };
}

export function sanitizeFilename(name: string): string {
  const base = name.replace(/[/\\?%*:|"<>]/g, '_').trim();
  return base.slice(0, 180) || 'attachment';
}
