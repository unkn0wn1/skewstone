import http from 'node:http'
import net from 'node:net'
import tls from 'node:tls'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import { AppError } from '../server/services/errors'
import { BlockedDestination, fetchSafely, followSafely, readCapped } from '../server/services/net-guard'
import { listRepository, MSG_FETCH } from '../server/services/plugins/repository'

const closers: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const close of closers.splice(0)) await close()
})

async function startHttpServer(handler: http.RequestListener): Promise<{ port: number; baseUrl: string }> {
  const server = http.createServer(handler)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const { port } = server.address() as AddressInfo
  return { port, baseUrl: `http://127.0.0.1:${port}` }
}

async function startTcpServer(onConnect: () => void): Promise<{ port: number }> {
  const server = net.createServer((socket) => {
    onConnect()
    socket.destroy()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const { port } = server.address() as AddressInfo
  return { port }
}

describe('net-guard DNS rebinding protection', () => {
  it.each([
    ['IPv4 loopback', ['127.0.0.1']],
    ['cloud metadata link-local', ['169.254.169.254']],
    ['IPv6 loopback', ['::1']],
    ['mixed public and private', ['93.184.216.34', '127.0.0.1']],
  ])('rejects socket connect with AppError when DNS rebinds to %s', async (_label, reboundAddresses) => {
    let tcpConnections = 0
    const { port } = await startTcpServer(() => {
      tcpConnections++
    })

    let calls = 0
    const rebindingResolve = async () => {
      calls++
      // First call is assertPublicDestination (passes with a public IP);
      // second call is the IP-pinned socket lookup (rebinds to a private IP).
      return calls === 1 ? ['93.184.216.34'] : reboundAddresses
    }

    await expect(
      fetchSafely(`https://rebind.example:${port}/secret`, { method: 'GET' }, { resolve: rebindingResolve }),
    ).rejects.toSatisfy((err: unknown) => err instanceof AppError && err.code === 'validation_failed' && /inside this network/.test(err.message))

    expect(calls).toBe(2)
    expect(tcpConnections).toBe(0)
  })

  it('rejects empty DNS answer on socket lookup with AppError', async () => {
    let calls = 0
    const resolve = async () => {
      calls++
      return calls === 1 ? ['93.184.216.34'] : []
    }

    await expect(
      fetchSafely('https://vanishing.example/secret', { method: 'GET' }, { resolve }),
    ).rejects.toSatisfy((err: unknown) => err instanceof AppError && err.code === 'validation_failed' && /did not resolve/.test(err.message))
    expect(calls).toBe(2)
  })

  it('preserves TLS SNI servername for HTTPS hostnames on the pinned transport', async () => {
    let seenSni: string | null = null
    const server = tls.createServer({
      SNICallback: (servername, cb) => {
        seenSni = servername
        cb(new Error('captured'))
      },
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
    const { port } = server.address() as AddressInfo

    await expect(
      fetchSafely(
        `https://sni-target.example:${port}/ping`,
        { method: 'GET' },
        { allowPrivate: true, resolve: async () => ['127.0.0.1'] },
      ),
    ).rejects.toThrow()

    expect(seenSni).toBe('sni-target.example')
  })
})

describe('fetchSafely transport', () => {
  it('supports POST with custom headers, JSON body, and returns standard Response fields', async () => {
    const received: { method?: string; url?: string; headers: http.IncomingHttpHeaders; body: string }[] = []
    const { port } = await startHttpServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => chunks.push(chunk))
      req.on('end', () => {
        received.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') })
        res.writeHead(201, 'Created', { 'content-type': 'application/json', 'x-echo': 'ok' })
        res.end(JSON.stringify({ accepted: true }))
      })
    })

    const res = await fetchSafely(
      `http://local-webhook.test:${port}/hook?a=1`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-custom-token': 'abc123' },
        body: JSON.stringify({ event: 'test', count: 2 }),
      },
      { allowPrivate: true, resolve: async () => ['127.0.0.1'] },
    )

    expect(res.status).toBe(201)
    expect(res.statusText).toBe('Created')
    expect(res.headers.get('x-echo')).toBe('ok')
    expect(await res.json()).toEqual({ accepted: true })
    expect(received).toHaveLength(1)
    expect(received[0]).toMatchObject({
      method: 'POST',
      url: '/hook?a=1',
      body: JSON.stringify({ event: 'test', count: 2 }),
    })
    expect(received[0]!.headers['x-custom-token']).toBe('abc123')
    expect(received[0]!.headers['content-type']).toBe('application/json')
  })

  it('handles 204 No Content without throwing on null-body status', async () => {
    const { baseUrl } = await startHttpServer((_req, res) => {
      res.writeHead(204, 'No Content')
      res.end()
    })

    const res = await fetchSafely(`${baseUrl}/empty`, { method: 'POST', body: '{}' }, { allowPrivate: true })
    expect(res.status).toBe(204)
    expect(res.body).toBeNull()
  })

  it('enforces redirect: manual and does not follow redirects', async () => {
    const paths: string[] = []
    const { baseUrl } = await startHttpServer((req, res) => {
      paths.push(req.url ?? '')
      if (req.url === '/start') {
        res.writeHead(302, { location: '/secret' })
        res.end()
        return
      }
      res.writeHead(200)
      res.end('should not be reached')
    })

    const res = await fetchSafely(`${baseUrl}/start`, { method: 'GET', redirect: 'follow' }, { allowPrivate: true })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/secret')
    await res.body?.cancel()
    expect(paths).toEqual(['/start'])
  })

  it('cancels in-flight and pre-aborted requests via AbortSignal', async () => {
    const { baseUrl } = await startHttpServer((_req, res) => {
      const timer = setTimeout(() => {
        res.writeHead(200)
        res.end('late')
      }, 5_000)
      res.on('close', () => clearTimeout(timer))
    })

    const preAborted = new AbortController()
    preAborted.abort(new DOMException('already aborted', 'AbortError'))
    await expect(
      fetchSafely(`${baseUrl}/slow`, { signal: preAborted.signal }, { allowPrivate: true }),
    ).rejects.toMatchObject({ name: 'AbortError' })

    const controller = new AbortController()
    setTimeout(() => controller.abort(), 30)
    await expect(
      fetchSafely(`${baseUrl}/slow`, { signal: controller.signal }, { allowPrivate: true }),
    ).rejects.toMatchObject({ name: 'AbortError' })

    await expect(
      fetchSafely(`${baseUrl}/slow`, { signal: AbortSignal.timeout(30) }, { allowPrivate: true }),
    ).rejects.toMatchObject({ name: 'TimeoutError' })
  })

  it('blocks private destinations unless allowPrivate is true', async () => {
    const { baseUrl } = await startHttpServer((_req, res) => {
      res.writeHead(200)
      res.end('ok')
    })

    await expect(fetchSafely(`${baseUrl}/ping`)).rejects.toBeInstanceOf(AppError)
    await expect(
      fetchSafely('https://private.example/ping', {}, { resolve: async () => ['127.0.0.1'] }),
    ).rejects.toBeInstanceOf(BlockedDestination)

    const ok = await fetchSafely(`${baseUrl}/ping`, {}, { allowPrivate: true })
    expect(ok.status).toBe(200)
    expect(await ok.text()).toBe('ok')
  })

  it('uses injected custom deps.fetch with redirect: manual when provided', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = []
    const customFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(input), init })
      return new Response('mocked', { status: 200 })
    }) as typeof fetch

    const res = await fetchSafely(
      'https://api.example/data#frag',
      { method: 'POST', body: 'hi', redirect: 'follow' },
      { fetch: customFetch, resolve: async () => ['93.184.216.34'] },
    )
    expect(await res.text()).toBe('mocked')
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://api.example/data')
    expect(calls[0]!.init?.redirect).toBe('manual')
  })

  it('followSafely follows safe redirects across hops on the pinned transport and streams to readCapped', async () => {
    const { baseUrl } = await startHttpServer((req, res) => {
      if (req.url === '/hop1') {
        res.writeHead(302, { location: '/final' })
        res.end('redirecting')
        return
      }
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('arrived')
    })

    const { res, finalUrl } = await followSafely(`${baseUrl}/hop1`, {
      resolve: async () => ['127.0.0.1'],
      allowPrivate: true,
    })
    expect(finalUrl).toBe(`${baseUrl}/final`)
    expect((await readCapped(res, 1024)).toString('utf8')).toBe('arrived')
  })

  it('aborts an in-progress streaming body when AbortSignal fires after headers arrive', async () => {
    const { baseUrl } = await startHttpServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.write('first-chunk')
      const timer = setTimeout(() => res.end('never'), 5_000)
      res.on('close', () => clearTimeout(timer))
    })

    const controller = new AbortController()
    const res = await fetchSafely(`${baseUrl}/stream`, { signal: controller.signal }, { allowPrivate: true })
    const reader = res.body!.getReader()
    const first = await reader.read()
    expect(Buffer.from(first.value!).toString('utf8')).toBe('first-chunk')
    controller.abort()
    await expect(reader.read()).rejects.toThrow()
  })

  it('readCapped stops reading oversized streaming responses on the pinned transport', async () => {
    const { baseUrl } = await startHttpServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/octet-stream' })
      res.end(Buffer.alloc(8192, 0x41))
    })

    const res = await fetchSafely(`${baseUrl}/big`, {}, { allowPrivate: true })
    await expect(readCapped(res, 1024)).rejects.toThrow(/too big/i)
  })

  it('plugins repository rejects DNS rebinding on the default pinned transport', async () => {
    let tcpConnections = 0
    const { port } = await startTcpServer(() => {
      tcpConnections++
    })

    let calls = 0
    const prevRepo = process.env.SITEBUILDER_PLUGIN_REPO_URL
    process.env.SITEBUILDER_PLUGIN_REPO_URL = `https://repo-rebind.example:${port}/repo`
    try {
      await expect(
        listRepository(undefined, {
          fetch: globalThis.fetch,
          resolve: async () => (++calls === 1 ? ['93.184.216.34'] : ['127.0.0.1']),
        }),
      ).rejects.toMatchObject({ message: MSG_FETCH })
      expect(calls).toBe(2)
      expect(tcpConnections).toBe(0)
    } finally {
      if (prevRepo === undefined) delete process.env.SITEBUILDER_PLUGIN_REPO_URL
      else process.env.SITEBUILDER_PLUGIN_REPO_URL = prevRepo
    }
  })

  it('rejects cleanly instead of crashing when an upstream returns a non-Fetch HTTP status like 600', async () => {
    const server = net.createServer((socket) => {
      socket.once('data', () => {
        socket.end('HTTP/1.1 600 Weird\r\nContent-Length: 0\r\n\r\n')
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
    const { port } = server.address() as AddressInfo

    await expect(
      fetchSafely(`http://127.0.0.1:${port}/weird`, {}, { allowPrivate: true }),
    ).rejects.toBeInstanceOf(RangeError)
  })

  it('followSafely strips credential headers across origins while keeping them on same-origin redirects', async () => {
    const destHeaders: http.IncomingHttpHeaders[] = []
    const dest = await startHttpServer((req, res) => {
      destHeaders.push(req.headers)
      res.writeHead(200)
      res.end('cross-origin-ok')
    })

    const originHeaders: http.IncomingHttpHeaders[] = []
    const origin = await startHttpServer((req, res) => {
      originHeaders.push(req.headers)
      if (req.url === '/hop1') {
        res.writeHead(302, { location: '/hop2' })
        res.end()
        return
      }
      if (req.url === '/hop2') {
        res.writeHead(302, { location: `${dest.baseUrl}/final` })
        res.end()
        return
      }
      res.writeHead(404)
      res.end()
    })

    const { res, finalUrl } = await followSafely(`${origin.baseUrl}/hop1`, {
      resolve: async () => ['127.0.0.1'],
      allowPrivate: true,
      headers: {
        Authorization: 'Bearer secret-token',
        'Proxy-Authorization': 'Basic proxy-secret',
        Cookie: 'session=abc',
        'X-Keep': 'yes',
      },
    })

    expect(finalUrl).toBe(`${dest.baseUrl}/final`)
    expect(await res.text()).toBe('cross-origin-ok')

    // Same-origin hop (/hop1 -> /hop2) keeps all headers
    expect(originHeaders).toHaveLength(2)
    expect(originHeaders[1]!.authorization).toBe('Bearer secret-token')
    expect(originHeaders[1]!['proxy-authorization']).toBe('Basic proxy-secret')
    expect(originHeaders[1]!.cookie).toBe('session=abc')
    expect(originHeaders[1]!['x-keep']).toBe('yes')

    // Cross-origin hop (/hop2 -> dest/final) strips credential headers and keeps non-sensitive ones
    expect(destHeaders).toHaveLength(1)
    expect(destHeaders[0]!.authorization).toBeUndefined()
    expect(destHeaders[0]!['proxy-authorization']).toBeUndefined()
    expect(destHeaders[0]!.cookie).toBeUndefined()
    expect(destHeaders[0]!['x-keep']).toBe('yes')
  })
})
