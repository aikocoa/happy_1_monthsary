import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

export function config(env) {
  const production = env.NODE_ENV === 'production'
  if (env.NODE_ENV && !['production', 'development', 'test'].includes(env.NODE_ENV)) {
    throw new Error('Unknown NODE_ENV')
  }
  const port = Number(env.PORT || 3000)
  const host = env.HOST || '127.0.0.1'
  const site = new URL(env.ORIGIN || `http://127.0.0.1:${port}`)
  const secure = site.protocol === 'https:'
  if (
    site.href !== site.origin + '/' ||
    (!secure &&
      (production ||
        site.protocol !== 'http:' ||
        !['localhost', '127.0.0.1', '[::1]'].includes(site.hostname)))
  ) {
    throw new Error('Set ORIGIN to the full HTTPS origin without a path (local HTTP only in development)')
  }
  if (secure && !['127.0.0.1', '::1'].includes(host)) {
    throw new Error('Bind to loopback behind a local TLS reverse proxy')
  }
  if (production && (!env.LETTER_PATH || !env.DATABASE_PATH || env.DEV_CODE)) {
    throw new Error('Set private LETTER_PATH and DATABASE_PATH, and remove DEV_CODE in production')
  }
  const dbPath = resolve(root, env.DATABASE_PATH || '.private/invitations.sqlite')
  const letterPath = resolve(root, env.LETTER_PATH || 'fixtures/development.txt')
  const dist = resolve(root, 'dist')
  if ([dbPath, letterPath].some((p) => p.startsWith(dist + '/')) || dbPath === letterPath) {
    throw new Error('Private paths must be distinct and outside dist')
  }
  return { port, host, site, secure, production, dbPath, letterPath, dist }
}

export function loadConfig() {
  process.umask(0o077)
  try {
    process.loadEnvFile(resolve(root, '.env'))
  } catch (err) {
    if (err.code !== 'ENOENT') throw err
  }
  return config(process.env)
}
