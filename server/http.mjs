import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { validCode } from './store.mjs'

const html = 'text/html; charset=utf-8'
const text = 'text/plain; charset=utf-8'
const css = 'text/css; charset=utf-8'
const js = 'text/javascript; charset=utf-8'
const gate = new Map([
  ['/', ['index.html', html]],
  ['/gate.js', ['gate.js', js]],
  ['/gate.css', ['gate.css', css]],
])
const art = new Map([
  ['/art.js', ['art.js', js]],
  ['/art.css', ['art.css', css]],
])
const secretPattern = /^[A-Za-z0-9_-]{43}$/
const fallbackStyle =
  'body{margin:0;background:white;color:#292627}article{max-width:64ch;margin:auto;padding:8vh 6vw;white-space:pre-wrap;overflow-wrap:anywhere;font:clamp(18px,2vw,21px)/1.7 Georgia,serif}'
const styleHash = createHash('sha256').update(fallbackStyle).digest('base64')
const policy = [
  "default-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "script-src 'self'",
  `style-src 'self' 'sha256-${styleHash}'`,
  "connect-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
].join('; ')

function fallback(letter) {
  const escaped = letter
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('\r', '&#13;')
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Private</title><style>${fallbackStyle}</style><article>${escaped}</article></html>`
}

async function jsonBody(req) {
  const parts = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1024) return null
    parts.push(chunk)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)))
  } catch {
    return null
  }
}

function limiter() {
  const buckets = new Map()
  return (ip, route) => {
    const now = Date.now()
    const key = route + ':' + ip
    let bucket = buckets.get(key)
    if (!bucket || bucket.expires <= now) {
      if (buckets.size >= 4096) {
        for (const [k, b] of buckets) if (b.expires <= now) buckets.delete(k)
        if (buckets.size >= 4096) return 60
      }
      bucket = { count: 0, expires: now + 60_000 }
      buckets.set(key, bucket)
    }
    if (++bucket.count > (route === '/invite' ? 60 : 16)) {
      return Math.ceil((bucket.expires - now) / 1000)
    }
    return 0
  }
}

export function createApp(config, store) {
  const { site, secure, letterPath, dist } = config
  const cookie = secure ? '__Host-session' : 'session'
  const throttle = limiter()
  let hashing = 0

  async function handle(req, res) {
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Content-Security-Policy', policy)
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    function send(status, type = text, body = '') {
      res.writeHead(status, { 'Content-Type': type })
      res.end(body)
    }
    function json(status, data) {
      send(status, 'application/json; charset=utf-8', JSON.stringify(data))
    }
    function setSession(session) {
      const { id = '', age = 0 } = session ?? {}
      const value = `${cookie}=${id}; Path=/; Max-Age=${age}; SameSite=Strict; HttpOnly`
      res.setHeader('Set-Cookie', value + (secure ? '; Secure' : ''))
    }

    // HTTPS mode accepts requests only from a trusted local TLS terminator.
    if (req.headers.host !== site.host || (secure && req.headers['x-forwarded-proto'] !== 'https')) {
      return send(403)
    }
    const entry = req.headers.cookie?.split(/;\s*/).find((v) => v.startsWith(cookie + '='))
    const raw = entry?.slice(cookie.length + 1)
    const id = raw && secretPattern.test(raw) ? raw : null
    const route = req.url
    if (req.method === 'GET') {
      const pub = gate.get(route)
      if (pub) return send(200, pub[1], await readFile(join(dist, pub[0])))
      const state = store.status(id)
      if (route === '/status') return json(200, state)
      // Deliberately serve no directory, Vite manifest, source maps or arbitrary paths.
      if (!state.authenticated) return send(404)
      const asset = art.get(route)
      if (asset) return send(200, asset[1], await readFile(join(dist, asset[0])))
      if (route === '/letter') return send(200, text, await readFile(letterPath))
      if (route === '/fallback') return send(200, html, fallback(await readFile(letterPath, 'utf8')))
      return send(404)
    }
    if (req.method !== 'POST' || !['/invite', '/unlock'].includes(route)) return send(404)
    // No cross-origin preflight, simple HTML form or foreign site is allowed.
    const fetchSite = req.headers['sec-fetch-site']
    if (
      req.headers.origin !== site.origin ||
      req.headers['x-requested-with'] !== 'fetch' ||
      (fetchSite && fetchSite !== 'same-origin') ||
      req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json'
    ) {
      return send(403)
    }
    const realIp = req.headers['x-real-ip']
    const ip = secure && isIP(realIp ?? '') ? realIp : req.socket.remoteAddress
    const wait = throttle(ip, route) || (hashing >= 6 && route === '/unlock' ? 2 : 0)
    if (wait) {
      res.setHeader('Retry-After', wait)
      return json(429, { retryAfter: wait })
    }
    const body = await jsonBody(req)
    if (route === '/invite') {
      const result =
        typeof body?.token === 'string' && secretPattern.test(body.token)
          ? store.invite(body.token, id)
          : null
      setSession(result?.session)
      return !result || result.locked ? json(403, { locked: true }) : json(200, { ok: true })
    }
    if (!validCode(body?.code)) return send(400)
    // Re-check the bound after reading the body to limit concurrent scrypt memory.
    if (hashing >= 6) {
      res.setHeader('Retry-After', '2')
      return json(429, { retryAfter: 2 })
    }
    hashing++
    try {
      const result = await store.unlock(id, body.code)
      if (result.locked) return json(403, result)
      if (result.remaining) return json(401, result)
      setSession(result.session)
      return json(200, { ok: true })
    } finally {
      hashing--
    }
  }

  return createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, (req, res) => {
    handle(req, res).catch(() => {
      // Never put request bodies, URLs, headers, secrets or file paths into logs.
      if (!res.headersSent) res.writeHead(500, { 'Cache-Control': 'no-store' })
      res.end()
    })
  })
}
