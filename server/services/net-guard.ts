// Guards for any request the server makes to an address someone typed (agent alerts, photo imports).
// HTTPS only, no credentials in the address, no private, loopback or link-local destinations. The resolved addresses
// are checked again at socket connect time via a pinned lookup callback, eliminating DNS rebinding TOCTOU. Callers
// must not follow redirects without checking each hop again (see followSafely).
import { promises as dns, type LookupAddress } from 'node:dns'
import http, { type IncomingMessage, type OutgoingHttpHeaders } from 'node:http'
import https from 'node:https'
import { isIP, type LookupFunction } from 'node:net'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import { AppError } from './errors'

/** The 16 bytes of an IPv6 address (any textual form, including a trailing dotted IPv4), or null. */
function ipv6Bytes(ip: string): number[] | null {
  let v = ip.toLowerCase().split('%')[0]!
  const dotted = v.match(/(\d+\.\d+\.\d+\.\d+)$/)
  if (dotted) {
    const p = dotted[1]!.split('.').map(Number)
    v = v.slice(0, -dotted[1]!.length) + `${((p[0]! << 8) | p[1]!).toString(16)}:${((p[2]! << 8) | p[3]!).toString(16)}`
  }
  const [head, tail] = v.includes('::') ? v.split('::') as [string, string] : [v, null]
  const h = head ? head.split(':') : []
  const t = tail ? tail.split(':') : []
  const groups = tail === null ? h : [...h, ...Array(8 - h.length - t.length).fill('0'), ...t]
  if (groups.length !== 8) return null
  return groups.flatMap((g) => {
    const n = parseInt(g || '0', 16)
    return [(n >> 8) & 255, n & 255]
  })
}

const v4 = (b: number[]) => b.join('.')

export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip)
  if (kind === 4) {
    const [a, b] = ip.split('.').map(Number) as [number, number]
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224
  }
  if (kind === 6) {
    const b = ipv6Bytes(ip)
    if (!b) return true
    const zero = (from: number, to: number) => b.slice(from, to).every((x) => x === 0)
    // IPv4 hidden inside IPv6: mapped (::ffff:a.b.c.d, also written ::ffff:7f00:1), compatible (::a.b.c.d),
    // NAT64 (64:ff9b::a.b.c.d) and 6to4 (2002:aabb:ccdd::). Judge the IPv4 address inside.
    if (zero(0, 10) && b[10] === 255 && b[11] === 255) return isPrivateAddress(v4(b.slice(12)))
    if (zero(0, 12)) return zero(12, 15) ? true : isPrivateAddress(v4(b.slice(12)))
    if (b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zero(4, 12)) return isPrivateAddress(v4(b.slice(12)))
    if (b[0] === 0x20 && b[1] === 0x02) return isPrivateAddress(v4(b.slice(2, 6)))
    const first = (b[0]! << 8) | b[1]!
    if ((first & 0xfe00) === 0xfc00) return true // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80 || (first & 0xffc0) === 0xfec0) return true // link-local, old site-local
    if (b[0] === 0xff) return true // multicast
    if (first === 0x2001 && b[2] === 0x0d && b[3] === 0xb8) return true // documentation
    if (first === 0x2001 && b[2] === 0 && b[3] === 0) return true // Teredo (hides an IPv4)
    return false
  }
  return true
}

/** Checks an address someone typed. Returns the cleaned URL (no #fragment). Throws validation_failed with a plain reason. */
export function checkPublicUrl(raw: string, opts: { allowHttp?: boolean; example?: string; credentialsHint?: string; field?: string } = {}): string {
  const field = opts.field ?? 'url'
  const bad = (message: string) => new AppError('validation_failed', message, [{ path: field, message }])
  let u: URL
  try {
    u = new URL(raw.trim())
  } catch {
    throw bad(`That is not a web address. It should look like ${opts.example ?? 'https://example.org/path'}.`)
  }
  const allowHttp = !!opts.allowHttp
  if (u.protocol !== 'https:' && !(allowHttp && u.protocol === 'http:')) throw bad('Use an https:// address.')
  if (u.username || u.password) throw bad(`Do not put a user name or password in the address.${opts.credentialsHint ?? ''}`)
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (!allowHttp) {
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) throw bad('That address points inside this network. Use a public address.')
    if (isIP(host) && isPrivateAddress(host)) throw bad('That address points inside this network. Use a public address.')
  }
  u.hash = ''
  return u.toString()
}

/** The destination is not allowed (private network, too many redirects). Retrying will not help. */
export class BlockedDestination extends Error {}

export type Resolver = (host: string) => Promise<string[]>
export const defaultResolver: Resolver = async (host) => (await dns.lookup(host, { all: true })).map((a) => a.address)

export async function assertPublicDestination(url: string, resolve: Resolver, allowPrivate: boolean) {
  const host = new URL(url).hostname.replace(/^\[|\]$/g, '')
  if (allowPrivate) return
  const addresses = isIP(host) ? [host] : await resolve(host)
  if (!addresses.length) throw new BlockedDestination(`The host ${host} did not resolve.`)
  if (addresses.some(isPrivateAddress)) throw new BlockedDestination(`The host ${host} points inside this network, so nothing was fetched or sent.`)
}

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304])

function abortReason(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason
  return new DOMException('The operation was aborted.', 'AbortError')
}

function asError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason))
}

function selectAddresses(hostname: string, raw: string[], allowPrivate: boolean, family?: number | string): LookupAddress[] {
  if (!raw.length) throw new AppError('validation_failed', `The host ${hostname} did not resolve.`)
  if (!allowPrivate && raw.some(isPrivateAddress)) {
    throw new AppError('validation_failed', `The host ${hostname} points inside this network, so nothing was fetched or sent.`)
  }
  const wanted = family === 4 || family === 'IPv4' ? 4 : family === 6 || family === 'IPv6' ? 6 : 0
  const entries: LookupAddress[] = []
  for (const addr of raw) {
    const kind = isIP(addr)
    if (kind !== 4 && kind !== 6) continue
    if (wanted && kind !== wanted) continue
    entries.push({ address: addr, family: kind })
  }
  if (!entries.length) {
    throw Object.assign(new Error(`No usable IP address found for ${hostname}.`), { code: 'ENOTFOUND' })
  }
  return entries
}

function createPinnedLookup(resolve: Resolver, allowPrivate: boolean): LookupFunction {
  return (hostname, options, callback) => {
    const host = hostname.replace(/^\[|\]$/g, '')
    const lookupPromise = isIP(host) ? Promise.resolve([host]) : resolve(host)
    lookupPromise.then(
      (addresses) => {
        try {
          const entries = selectAddresses(host, addresses, allowPrivate, options?.family)
          if (options?.all) callback(null, entries)
          else callback(null, entries[0]!.address, entries[0]!.family)
        } catch (err) {
          callback(err as NodeJS.ErrnoException, '')
        }
      },
      (err) => {
        callback(err as NodeJS.ErrnoException, '')
      },
    )
  }
}

async function prepareBody(body: BodyInit | null | undefined, headers: Headers): Promise<Buffer | NodeReadableStream<Uint8Array> | null> {
  if (body == null) return null
  if (typeof body === 'string') {
    if (!headers.has('content-type')) headers.set('content-type', 'text/plain;charset=UTF-8')
    return Buffer.from(body, 'utf8')
  }
  if (body instanceof URLSearchParams) {
    if (!headers.has('content-type')) headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8')
    return Buffer.from(body.toString(), 'utf8')
  }
  if (body instanceof ArrayBuffer) return Buffer.from(body)
  if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength)
  if (body instanceof Blob) {
    if (body.type && !headers.has('content-type')) headers.set('content-type', body.type)
    return Buffer.from(await body.arrayBuffer())
  }
  if (body instanceof ReadableStream) return body as unknown as NodeReadableStream<Uint8Array>
  if (body instanceof FormData) {
    const tmp = new Response(body)
    const ct = tmp.headers.get('content-type')
    if (ct && !headers.has('content-type')) headers.set('content-type', ct)
    return Buffer.from(await tmp.arrayBuffer())
  }
  throw new TypeError('Unsupported request body type.')
}

function toOutgoingHeaders(headers: Headers, body: Buffer | NodeReadableStream<Uint8Array> | null): OutgoingHttpHeaders {
  const out: OutgoingHttpHeaders = {}
  for (const [key, value] of headers.entries()) out[key] = value
  if (Buffer.isBuffer(body) && !headers.has('content-length') && !headers.has('transfer-encoding')) {
    out['content-length'] = String(body.byteLength)
  }
  return out
}

function toResponse(incoming: IncomingMessage, method: string): Response {
  const status = incoming.statusCode ?? 500
  const statusText = incoming.statusMessage ?? ''
  const headers = new Headers()
  for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
    const name = incoming.rawHeaders[i]
    const value = incoming.rawHeaders[i + 1]
    if (name !== undefined && value !== undefined) headers.append(name, value)
  }
  if (method === 'HEAD' || NULL_BODY_STATUSES.has(status)) {
    incoming.resume()
    return new Response(null, { status, statusText, headers })
  }
  const stream = Readable.toWeb(incoming) as unknown as ReadableStream<Uint8Array>
  return new Response(stream, { status, statusText, headers })
}

function sendBody(req: http.ClientRequest, body: Buffer | NodeReadableStream<Uint8Array> | null): void {
  if (body === null) {
    req.end()
    return
  }
  if (Buffer.isBuffer(body)) {
    req.end(body)
    return
  }
  const nodeStream = Readable.fromWeb(body)
  nodeStream.on('error', (err) => req.destroy(err))
  nodeStream.pipe(req)
}

function dispatchPinned(
  req: http.ClientRequest,
  method: string,
  body: Buffer | NodeReadableStream<Uint8Array> | null,
  signal?: AbortSignal,
): Promise<Response> {
  return new Promise<Response>((resolvePromise, rejectPromise) => {
    let settled = false
    let activeIncoming: IncomingMessage | null = null
    const onAbort = () => {
      const reason = abortReason(signal!)
      const err = asError(reason)
      if (!settled) {
        settled = true
        rejectPromise(reason)
      }
      activeIncoming?.destroy(err)
      req.destroy(err)
    }
    const cleanupSignal = () => signal?.removeEventListener('abort', onAbort)
    req.on('error', (err) => {
      cleanupSignal()
      if (!settled) {
        settled = true
        rejectPromise(err)
      }
    })
    req.on('response', (incoming) => {
      incoming.once('close', cleanupSignal)
      if (signal?.aborted) {
        incoming.resume()
        onAbort()
        return
      }
      if (settled) return
      settled = true
      try {
        const res = toResponse(incoming, method)
        if (res.body) activeIncoming = incoming
        resolvePromise(res)
      } catch (err) {
        cleanupSignal()
        incoming.destroy()
        req.destroy()
        rejectPromise(err)
      }
    })
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    sendBody(req, body)
  })
}

async function pinnedRequest(checkedUrl: string, init: RequestInit, resolve: Resolver, allowPrivate: boolean): Promise<Response> {
  const signal = init.signal ?? undefined
  if (signal?.aborted) throw abortReason(signal)

  const u = new URL(checkedUrl)
  const cleanHost = u.hostname.replace(/^\[|\]$/g, '')
  if (!allowPrivate && isIP(cleanHost) && isPrivateAddress(cleanHost)) {
    throw new AppError('validation_failed', `The host ${cleanHost} points inside this network, so nothing was fetched or sent.`)
  }

  const method = (init.method ?? 'GET').toUpperCase()
  const reqHeaders = new Headers(init.headers)
  const body = method === 'GET' || method === 'HEAD' ? null : await prepareBody(init.body, reqHeaders)
  if (signal?.aborted) throw abortReason(signal)

  const isHttps = u.protocol === 'https:'
  const options: http.RequestOptions = {
    protocol: u.protocol,
    hostname: cleanHost,
    port: u.port ? Number(u.port) : isHttps ? 443 : 80,
    path: `${u.pathname}${u.search}`,
    method,
    headers: toOutgoingHeaders(reqHeaders, body),
    agent: false,
    lookup: createPinnedLookup(resolve, allowPrivate),
  }
  const req = isHttps
    ? https.request({ ...options, ...(isIP(cleanHost) ? {} : { servername: cleanHost }) })
    : http.request(options)
  return dispatchPinned(req, method, body, signal)
}

export interface FetchSafelyDeps {
  fetch?: typeof fetch
  resolve?: Resolver
  allowPrivate?: boolean
  urlOpts?: Omit<Parameters<typeof checkPublicUrl>[1], 'allowHttp'>
}

/**
 * Send one SSRF-guarded HTTP(S) request without following redirects.
 * Uses an IP-pinned node:http/node:https transport by default; when a custom deps.fetch is injected for tests,
 * validates the destination and delegates to deps.fetch with redirect: 'manual'.
 */
export async function fetchSafely(
  url: string,
  init: RequestInit = {},
  deps: FetchSafelyDeps = {},
): Promise<Response> {
  const allowPrivate = !!deps.allowPrivate
  const resolve = deps.resolve ?? defaultResolver
  const checked = checkPublicUrl(url, { ...deps.urlOpts, allowHttp: allowPrivate })
  await assertPublicDestination(checked, resolve, allowPrivate)
  if (deps.fetch && deps.fetch !== globalThis.fetch) {
    return deps.fetch(checked, { ...init, redirect: 'manual' })
  }
  return pinnedRequest(checked, init, resolve, allowPrivate)
}

const CROSS_ORIGIN_STRIP_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie'])

function stripSensitiveHeaders(headers: Record<string, string> | undefined): Record<string, string> | undefined {
  if (!headers) return undefined
  const next: Record<string, string> = {}
  for (const [key, value] of Object.entries(headers)) {
    if (!CROSS_ORIGIN_STRIP_HEADERS.has(key.toLowerCase())) next[key] = value
  }
  return next
}

/**
 * GET an address, following at most `maxRedirects` redirects by hand and checking every hop like the first one.
 * Returns the final response (not yet read).
 */
export async function followSafely(
  url: string,
  deps: { fetch?: typeof fetch; resolve: Resolver; allowPrivate: boolean; maxRedirects?: number; timeoutMs?: number; headers?: Record<string, string> },
): Promise<{ res: Response; finalUrl: string }> {
  let current = url
  let headers = deps.headers
  for (let hop = 0; hop <= (deps.maxRedirects ?? 3); hop++) {
    const checked = checkPublicUrl(current, { allowHttp: deps.allowPrivate })
    const res = await fetchSafely(
      checked,
      { method: 'GET', headers, signal: AbortSignal.timeout(deps.timeoutMs ?? 20_000) },
      { fetch: deps.fetch, resolve: deps.resolve, allowPrivate: deps.allowPrivate },
    )
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel().catch(() => {})
      const loc = res.headers.get('location')
      if (!loc) throw new BlockedDestination(`The address answered with a redirect (${res.status}) but no new address.`)
      const currentUrl = new URL(checked)
      const nextUrl = new URL(loc, currentUrl)
      if (nextUrl.origin !== currentUrl.origin) headers = stripSensitiveHeaders(headers)
      current = nextUrl.toString()
      continue
    }
    return { res, finalUrl: checked }
  }
  throw new BlockedDestination(`Too many redirects (more than ${deps.maxRedirects ?? 3}).`)
}

/** Read a response body, stopping with an error once it passes maxBytes (the Content-Length header is not trusted). */
export async function readCapped(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length') ?? '0')
  if (declared > maxBytes) throw new Error(`The file is too big (${Math.ceil(declared / 1048576)} MB). The limit is ${Math.floor(maxBytes / 1048576)} MB.`)
  if (!res.body) return Buffer.alloc(0)
  const reader = res.body.getReader()
  const chunks: Buffer[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw new Error(`The file is too big. The limit is ${Math.floor(maxBytes / 1048576)} MB.`)
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}
