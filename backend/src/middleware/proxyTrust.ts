import crypto from 'node:crypto';
import net from 'node:net';
import type { Request } from 'express';

export type ProxyTrustMode = 'none' | 'render' | 'trusted_ips';

export interface ProxyTrustConfig {
  mode: ProxyTrustMode;
  trustedProxyIps: string[];
  edgeProxySecret?: string;
}

function addSpecToBlockList(blockList: net.BlockList, rawSpec: string): void {
  const spec = rawSpec.trim().toLowerCase();
  if (!spec) return;

  if (spec === 'loopback') {
    blockList.addSubnet('127.0.0.0', 8, 'ipv4');
    blockList.addAddress('::1', 'ipv6');
    return;
  }
  if (spec === 'linklocal') {
    blockList.addSubnet('169.254.0.0', 16, 'ipv4');
    blockList.addSubnet('fe80::', 10, 'ipv6');
    return;
  }
  if (spec === 'uniquelocal') {
    blockList.addSubnet('10.0.0.0', 8, 'ipv4');
    blockList.addSubnet('172.16.0.0', 12, 'ipv4');
    blockList.addSubnet('192.168.0.0', 16, 'ipv4');
    blockList.addSubnet('fc00::', 7, 'ipv6');
    return;
  }

  const slashIdx = spec.indexOf('/');
  if (slashIdx === -1) {
    const normalized = stripIpv4MappedPrefix(spec);
    const ipVersion = net.isIP(normalized);
    if (ipVersion === 4) {
      blockList.addAddress(normalized, 'ipv4');
      return;
    }
    if (ipVersion === 6) {
      blockList.addAddress(normalized, 'ipv6');
      return;
    }
    throw new Error(`Invalid trusted proxy IP entry: "${rawSpec}"`);
  }

  const network = stripIpv4MappedPrefix(spec.slice(0, slashIdx));
  const prefixRaw = spec.slice(slashIdx + 1);
  if (!/^\d+$/.test(prefixRaw)) {
    throw new Error(`Invalid trusted proxy CIDR entry: "${rawSpec}"`);
  }
  const prefix = Number.parseInt(prefixRaw, 10);
  const ipVersion = net.isIP(network);
  if (ipVersion === 4 && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
    blockList.addSubnet(network, prefix, 'ipv4');
    return;
  }
  if (ipVersion === 6 && Number.isInteger(prefix) && prefix >= 0 && prefix <= 128) {
    blockList.addSubnet(network, prefix, 'ipv6');
    return;
  }

  throw new Error(`Invalid trusted proxy CIDR entry: "${rawSpec}"`);
}

export function stripIpv4MappedPrefix(ip: string): string {
  const trimmed = ip.trim();
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    const candidate = trimmed.slice(7);
    if (net.isIPv4(candidate)) {
      return candidate;
    }
  }
  return trimmed;
}

/**
 * Normalizes client IPs for rate-limiting keys (canonicalizes IPv4-mapped IPv6 and
 * masks IPv6 addresses to /64 so low-bit interface identifier rotation cannot bypass limits).
 */
export function normalizeIpForRateLimit(rawIp: string | undefined): string {
  if (!rawIp) return 'unknown';
  const cleaned = stripIpv4MappedPrefix(rawIp.split('%')[0] ?? rawIp);
  if (net.isIPv4(cleaned)) {
    return cleaned;
  }
  if (net.isIPv6(cleaned)) {
    // Expand :: shorthand safely via URL/parse-free hex group expansion to compute /64 prefix
    const halves = cleaned.split('::');
    if (halves.length <= 2) {
      const left = halves[0] ? halves[0].split(':').filter(Boolean) : [];
      const right = halves[1] ? halves[1].split(':').filter(Boolean) : [];
      const missing = 8 - (left.length + right.length);
      if (missing >= 0) {
        const groups = [
          ...left,
          ...Array.from({ length: missing }, () => '0'),
          ...right,
        ].map((g) => g.padStart(4, '0').toLowerCase());
        if (groups.length === 8) {
          return `${groups.slice(0, 4).join(':')}::/64`;
        }
      }
    }
    return cleaned.toLowerCase();
  }
  return cleaned;
}

export function validateTrustedProxyEntries(entries: string[]): void {
  const blockList = new net.BlockList();
  for (const entry of entries) {
    addSpecToBlockList(blockList, entry);
  }
}

const RENDER_INFRA_PROXY_BLOCKLIST = (() => {
  const bl = new net.BlockList();
  // Private/internal reverse-proxy & CGNAT/loopback ranges used by ingress load balancers,
  // never arbitrary public internet caller IPs.
  bl.addSubnet('10.0.0.0', 8, 'ipv4');
  bl.addSubnet('172.16.0.0', 12, 'ipv4');
  bl.addSubnet('192.168.0.0', 16, 'ipv4');
  bl.addSubnet('100.64.0.0', 10, 'ipv4');
  bl.addSubnet('169.254.0.0', 16, 'ipv4');
  bl.addSubnet('127.0.0.0', 8, 'ipv4');
  bl.addAddress('::1', 'ipv6');
  bl.addSubnet('fc00::', 7, 'ipv6');
  bl.addSubnet('fe80::', 10, 'ipv6');
  return bl;
})();

function isIpInBlockList(blockList: net.BlockList, rawIp: string): boolean {
  const normalized = stripIpv4MappedPrefix(rawIp.split('%')[0] ?? rawIp);
  const version = net.isIP(normalized);
  if (version === 4) {
    return blockList.check(normalized, 'ipv4');
  }
  if (version === 6) {
    return blockList.check(normalized, 'ipv6');
  }
  return false;
}

export function createTrustProxyPredicate(
  config: ProxyTrustConfig,
): (ip: string, hopIndex: number) => boolean {
  if (config.mode === 'none') {
    return () => false;
  }

  if (config.mode === 'render') {
    // Require hop 0 to come from an internal/private LB address rather than blindly
    // trusting arbitrary public direct callers by hop position alone.
    return (ip: string, hopIndex: number) =>
      hopIndex === 0 && isIpInBlockList(RENDER_INFRA_PROXY_BLOCKLIST, ip);
  }

  const blockList = new net.BlockList();
  for (const entry of config.trustedProxyIps) {
    addSpecToBlockList(blockList, entry);
  }

  return (ip: string, hopIndex: number) => {
    if (hopIndex >= 5) {
      return false;
    }
    return isIpInBlockList(blockList, ip);
  };
}

function safeHeaderEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Resolves the effective client IP for rate-limit accounting without letting untrusted callers
 * spoof headers. Only honors upstream Vercel client IP headers when EDGE_PROXY_SECRET matches
 * AND Express has already resolved through at least one trusted proxy hop.
 */
export function resolveEffectiveClientIp(
  req: Request,
  config: ProxyTrustConfig,
): string {
  const baseIp = req.ip || req.socket?.remoteAddress || 'unknown';

  const trustPredicate = createTrustProxyPredicate(config);
  const immediatePeer = req.socket?.remoteAddress;
  const peerTrusted =
    typeof immediatePeer === 'string' && immediatePeer.length > 0
      ? trustPredicate(immediatePeer, 0)
      : false;

  if (config.edgeProxySecret && peerTrusted) {
    const incomingSecretRaw = req.headers['x-udaan-proxy-secret'];
    const incomingSecret = Array.isArray(incomingSecretRaw)
      ? incomingSecretRaw[0]
      : incomingSecretRaw;
    if (
      typeof incomingSecret === 'string' &&
      incomingSecret.length > 0 &&
      safeHeaderEquals(incomingSecret, config.edgeProxySecret)
    ) {
      const vercelClientHeader = req.headers['x-vercel-forwarded-for'] ?? req.headers['x-real-ip'];
      const candidateRaw = Array.isArray(vercelClientHeader)
        ? vercelClientHeader[0]
        : vercelClientHeader;
      if (typeof candidateRaw === 'string' && candidateRaw.trim().length > 0) {
        // Rightmost entry in x-vercel-forwarded-for or x-real-ip set by authenticated Edge proxy
        const rightmost = stripIpv4MappedPrefix(
          (candidateRaw.split(',').pop() ?? '').trim(),
        );
        if (net.isIP(rightmost) !== 0) {
          return normalizeIpForRateLimit(rightmost);
        }
      }
    }
  }

  return normalizeIpForRateLimit(baseIp);
}
