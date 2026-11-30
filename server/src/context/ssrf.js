// Outbound requests to admin-supplied addresses (URL sources, MCP servers): only public http(s) hosts, checked after DNS
// resolution and again on every redirect, with time and size limits. lookup is injectable for tests.
//
// A host that resolves differently between the check and the connection (DNS rebinding) is not fully covered: fetch
// resolves again. The check still stops plain links to loopback, private ranges and cloud metadata addresses.
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { ContextError } from './errors.js';

const V4_BLOCKED = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const v4num = (ip) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
const inV4 = (ip, [base, bits]) => Math.floor(v4num(ip) / 2 ** (32 - bits)) === Math.floor(v4num(base) / 2 ** (32 - bits));

// Expands an IPv6 address to eight 16-bit groups (handles :: and an embedded dotted IPv4 tail).
function v6groups(ip) {
  let s = ip.toLowerCase().split('%')[0];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4) {
    const n = v4num(v4[1]);
    s = s.slice(0, -v4[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = s.split('::');
  const h = head ? head.split(':') : [];
  const t = tail !== undefined ? (tail ? tail.split(':') : []) : [];
  const fill = tail !== undefined ? Array(8 - h.length - t.length).fill('0') : [];
  return [...h, ...fill, ...t].map((g) => parseInt(g || '0', 16));
}

export function isPrivateAddress(ip) {
  const kind = isIP(ip);
  if (kind === 4) return V4_BLOCKED.some((r) => inV4(ip, r)) || ip === '255.255.255.255';
  if (kind !== 6) return true;
  const g = v6groups(ip);
  const embedded = () => `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  if (g.every((x) => x === 0)) return true; // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1
  if (g.slice(0, 5).every((x) => x === 0) && (g[5] === 0xffff || g[5] === 0)) return isPrivateAddress(embedded()); // mapped / compatible IPv4
  if (g[0] === 0x64 && g[1] === 0xff9b) return isPrivateAddress(embedded()); // NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site local (deprecated)
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x2002) return isPrivateAddress(`${g[1] >> 8}.${g[1] & 255}.${g[2] >> 8}.${g[2] & 255}`); // 6to4
  return false;
}

const BLOCKED_NAMES = /(^|\.)(localhost|local|internal|localdomain|home\.arpa)$/i;

// Throws ContextError('bad_url' | 'blocked_address' | 'dns') unless url is http(s) to a public host. Returns the URL.
export async function checkUrl(raw, { lookup = dnsLookup, allowPrivate = false } = {}) {
  let url;
  try { url = new URL(String(raw)); } catch { throw new ContextError('bad_url', 'Not a valid URL'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new ContextError('bad_url', 'Only http and https addresses are allowed');
  if (url.username || url.password) throw new ContextError('bad_url', 'Put credentials in the token field, not in the URL');
  if (allowPrivate) return url;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new ContextError('blocked_address', 'Private, loopback and link-local addresses are not allowed');
    return url;
  }
  if (BLOCKED_NAMES.test(host) || !host.includes('.')) throw new ContextError('blocked_address', 'Local host names are not allowed');
  let addresses;
  try { addresses = await lookup(host, { all: true, verbatim: true }); } catch { throw new ContextError('dns', `Could not resolve ${host}`); }
  const list = (Array.isArray(addresses) ? addresses : [addresses]).map((a) => (typeof a === 'string' ? a : a.address));
  if (!list.length) throw new ContextError('dns', `Could not resolve ${host}`);
  if (list.some(isPrivateAddress)) throw new ContextError('blocked_address', `${host} resolves to a private or loopback address`);
  return url;
}

// Reads a response body up to maxBytes. Returns { text, truncated }.
export async function readCapped(res, maxBytes) {
  if (!res.body) return { text: '', truncated: false };
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - size));
      size = maxBytes;
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    size += value.length;
  }
  return { text: Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8'), truncated };
}

// GET with the guard on every hop. Returns { url, status, contentType, text, truncated }.
export async function guardedGet(raw, { fetch = globalThis.fetch, lookup, allowPrivate = false, timeoutMs = 15_000, maxBytes = 2_000_000, maxRedirects = 3, headers = {} } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  let url = await checkUrl(raw, { lookup, allowPrivate });
  for (let hop = 0; ; hop++) {
    const res = await fetch(url.href, { method: 'GET', redirect: 'manual', signal, headers: { 'User-Agent': 'Ranked-context/1', Accept: 'text/html, text/plain, text/markdown;q=0.9, */*;q=0.1', ...headers } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel().catch(() => {});
      if (hop >= maxRedirects) throw new ContextError('redirects', 'Too many redirects');
      url = await checkUrl(new URL(res.headers.get('location'), url).href, { lookup, allowPrivate });
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new ContextError('http', `The server answered HTTP ${res.status}`);
    }
    const { text, truncated } = await readCapped(res, maxBytes);
    return { url: url.href, status: res.status, contentType: res.headers.get('content-type') ?? '', text, truncated };
  }
}
