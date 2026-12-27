import https from 'https';
import { lookup } from 'dns/promises';
import { BlockList, isIP, type LookupFunction } from 'net';

const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 10_000;
export const MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024;

export class SafeFetchError extends Error {}

// Private, local, shared, documentation, multicast and reserved ranges.
const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  // IPv4-mapped addresses (::ffff:a.b.c.d) are checked against the IPv4
  // rules by BlockList itself; a ::ffff:0:0/96 rule here would match all IPv4.
  ['::', 128], ['::1', 128],
  ['64:ff9b::', 96], ['64:ff9b:1::', 48], // NAT64
  ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['2002::', 16],
  ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

export function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return true;
  return blocked.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

/** Resolve a host and refuse it if any of its addresses is private or local. */
async function resolvePublicAddress(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, '');
  const addresses = await lookup(host, { all: true, verbatim: true }).catch(() => {
    throw new SafeFetchError(`Could not resolve ${host}`);
  });
  if (addresses.length === 0 || addresses.some((a) => isBlockedAddress(a.address))) {
    throw new SafeFetchError('Links to private or local network addresses are not allowed');
  }
  return addresses[0];
}

function validateUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeFetchError('Not a valid link');
  }
  if (url.protocol !== 'https:') throw new SafeFetchError('Only https links are allowed');
  if (url.port && url.port !== '443') throw new SafeFetchError('Only the standard https port is allowed');
  if (url.username || url.password) throw new SafeFetchError('Links with credentials are not allowed');
  return url;
}

type Hop =
  | { kind: 'redirect'; location: string }
  | { kind: 'body'; data: Buffer; contentType: string | undefined };

/** One request, connected to exactly the address that passed the check. */
function requestOnce(
  url: URL,
  address: { address: string; family: number },
  signal: AbortSignal,
): Promise<Hop> {
  // Pin the connection to the checked address, so DNS can't change between
  // the check and the connection.
  const pinnedLookup: LookupFunction = (_host, options, callback) => {
    if (options.all) {
      callback(null, [{ address: address.address, family: address.family }]);
    } else {
      callback(null, address.address, address.family);
    }
  };

  return new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: 'GET',
        lookup: pinnedLookup,
        signal,
        headers: {
          Accept: 'image/webp,image/png,image/jpeg,image/gif;q=0.9,*/*;q=0.1',
          'User-Agent': 'Shelflog cover fetcher',
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          resolve({ kind: 'redirect', location: res.headers.location });
          return;
        }
        if (status < 200 || status >= 300) {
          res.resume();
          reject(new SafeFetchError(`The link returned HTTP ${status}`));
          return;
        }
        const declared = Number(res.headers['content-length']);
        if (declared > MAX_DOWNLOAD_BYTES) {
          res.destroy();
          reject(new SafeFetchError('The image is larger than 10 MB'));
          return;
        }

        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_DOWNLOAD_BYTES) {
            res.destroy();
            reject(new SafeFetchError('The image is larger than 10 MB'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () =>
          resolve({
            kind: 'body',
            data: Buffer.concat(chunks),
            contentType: res.headers['content-type'],
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('error', (err) =>
      reject(
        err.name === 'AbortError'
          ? new SafeFetchError('The link took longer than 10 seconds')
          : new SafeFetchError(`Could not download the link: ${err.message}`),
      ),
    );
    req.end();
  });
}

/**
 * Download a public https resource: private and local addresses are refused,
 * including after each redirect (at most 3). Stops after 10 s or 10 MB.
 */
export async function safeFetch(rawUrl: string): Promise<{ data: Buffer; finalUrl: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    let url = validateUrl(rawUrl);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const address = await resolvePublicAddress(url.hostname);
      const result = await requestOnce(url, address, controller.signal);
      if (result.kind === 'body') return { data: result.data, finalUrl: url.toString() };
      url = validateUrl(new URL(result.location, url).toString());
    }
    throw new SafeFetchError(`The link redirected more than ${MAX_REDIRECTS} times`);
  } catch (err) {
    if (controller.signal.aborted) throw new SafeFetchError('The link took longer than 10 seconds');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
