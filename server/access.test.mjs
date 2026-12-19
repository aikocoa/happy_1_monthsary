import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { config } from './config.mjs'
import { createApp } from './http.mjs'
import { openStore } from './store.mjs'

const fixtureCode = '0'.repeat(8)
const wrongCode = '9'.repeat(8)
const fixtureText = 'First line.\r\n\r\n<sample> & “Unicode” e\u0301 ♡  \n  ending\n'
const invalid = 'x'.repeat(43)

async function sandbox(t) {
  const dir = await mkdtemp(join(tmpdir(), 'access-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

async function setup(t, secure = false) {
  const dir = await sandbox(t)
  const settings = config({
    DATABASE_PATH: join(dir, 'db.sqlite'),
    LETTER_PATH: join(dir, 'private.txt'),
    NODE_ENV: secure ? 'production' : 'test',
    ORIGIN: secure ? 'https://127.0.0.1' : 'http://127.0.0.1',
  })
  settings.dist = dir
  await writeFile(settings.letterPath, fixtureText)
  for (const file of ['index.html', 'gate.js', 'gate.css', 'art.js', 'art.css', 'art.js.map']) {
    await writeFile(join(dir, file), file)
  }
  const store = openStore(settings.dbPath)
  const app = createApp(settings, store)
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  settings.site.port = String(app.address().port)
  t.after(async () => {
    await new Promise((resolve) => app.close(resolve))
    store.close()
  })

  async function request(path, cookie = '', body, extra = {}) {
    return fetch('http://' + settings.site.host + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        cookie,
        'content-type': 'application/json',
        'x-requested-with': 'fetch',
        origin: settings.site.origin,
        ...(secure && { 'x-forwarded-proto': 'https' }),
        ...extra,
      },
      body: JSON.stringify(body),
    })
  }
  async function exchange(token) {
    const res = await request('/invite', '', { token })
    assert.equal(res.status, 200)
    return session(res)
  }
  const unlock = (cookie, code = fixtureCode) => request('/unlock', cookie, { code })
  const status = (cookie) => request('/status', cookie).then((r) => r.json())
  return { settings, store, request, exchange, unlock, status }
}

function session(response) {
  return response.headers.get('set-cookie').split(';')[0]
}

test('only a neutral gate is public; session rotation authorizes exact bytes and safe fallback HTML', async (t) => {
  const { store, request, exchange, unlock, status, settings } = await setup(t)
  const { token } = await store.create(fixtureCode)
  assert.match(token, /^[a-zA-Z0-9_-]{43}$/)
  for (const path of ['/', '/gate.js', '/gate.css']) {
    const res = await request(path)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
    assert.match(res.headers.get('x-robots-tag'), /noindex/)
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/)
    assert.equal((await res.text()).includes(fixtureText), false)
  }
  const pending = await exchange(token)
  assert.deepEqual(await status(''), { authenticated: false, locked: false })
  assert.deepEqual(await status(pending), { authenticated: false, locked: false, pending: true })
  const protectedPaths = ['/letter', '/fallback', '/art.js', '/art.css']
  const denied = ['/art.js.map', '/private.txt', '/db.sqlite', '/.env', '/owner', '/art.js?query=1']
  for (const path of [...protectedPaths, ...denied]) {
    for (const cookie of ['', pending]) {
      assert.equal((await request(path, cookie)).status, 404)
    }
  }
  const res = await unlock(pending)
  assert.equal(res.status, 200)
  const auth = session(res)
  assert.notEqual(auth, pending)
  assert.deepEqual(await status(pending), { authenticated: false, locked: false })
  assert.match(res.headers.get('set-cookie'), /SameSite=Strict; HttpOnly/)
  assert.deepEqual(await status(auth), { authenticated: true, locked: false })
  assert.equal((await request('/letter', pending)).status, 404)
  for (const path of protectedPaths) {
    const content = await request(path, auth)
    assert.equal(content.status, 200)
    assert.match(content.headers.get('cache-control'), /no-store/)
    if (path === '/letter')
      assert.deepEqual(Buffer.from(await content.arrayBuffer()), Buffer.from(fixtureText))
    if (path === '/fallback') assert.match(await content.text(), /&#13;\n&#13;\n&lt;sample&gt; &amp;/)
  }
  for (const path of denied) assert.equal((await request(path, auth)).status, 404)
  const secondPending = await exchange(token)
  const db = new DatabaseSync(settings.dbPath)
  try {
    const row = db.prepare('SELECT verifier, salt, passkey FROM invitations').get()
    assert.equal(row.verifier.length, 32)
    assert.equal(row.salt.length, 16)
    assert.equal(row.passkey.length, 32)
    db.exec('UPDATE sessions SET expires = 0')
  } finally {
    db.close()
  }
  assert.deepEqual(await status(secondPending), { authenticated: false, locked: false })
  assert.equal((await request('/letter', auth)).status, 404)
})

test('unknown invitations, anonymous posts, cross-site posts and malformed bodies cannot consume attempts', async (t) => {
  const { store, request, exchange, unlock } = await setup(t)
  const { token } = await store.create(fixtureCode)
  const pending = await exchange(token)
  for (const value of [invalid, '', null]) {
    const res = await request('/invite', '', { token: value })
    assert.equal(res.status, 403)
    assert.deepEqual(await res.json(), { locked: true })
  }
  assert.equal((await unlock('', wrongCode)).status, 403)
  for (const headers of [
    { origin: 'https://example.org' },
    { 'x-requested-with': '' },
    { 'content-type': 'text/plain' },
  ]) {
    assert.equal((await request('/unlock', pending, { code: wrongCode }, headers)).status, 403)
  }
  assert.equal((await unlock(pending, '')).status, 400)
  assert.equal((await unlock(pending, 'x'.repeat(1100))).status, 400)
  assert.equal(store.list()[0].failures, 0)
})

test('only eight ASCII digits are accepted and invalid input never spends an attempt', async (t) => {
  const { store, exchange, unlock, status } = await setup(t)
  const { id, token } = await store.create(fixtureCode)
  const pending = await exchange(token)
  for (const malformed of [
    fixtureCode.slice(1),
    fixtureCode + '1',
    '１２３４５６７８',
    'abcdefgh',
    12345678,
    fixtureCode + '\n',
    null,
  ]) {
    await assert.rejects(store.create(malformed, id), /eight ASCII digits/)
    assert.equal((await unlock(pending, malformed)).status, 400)
  }
  assert.deepEqual(await status(pending), { authenticated: false, locked: false, pending: true })
  assert.equal(store.list()[0].failures, 0)
  assert.equal((await unlock(pending)).status, 200)
})

test('errors accumulate across sessions, successful entry and restart; only owner reset reopens a locked link', async (t) => {
  const { store, request, exchange, unlock, status, settings } = await setup(t)
  const { id, token } = await store.create(fixtureCode)
  const auth = session(await unlock(await exchange(token)))
  for (let remaining = 4; remaining >= 0; remaining--) {
    const response = await unlock(await exchange(token), wrongCode)
    assert.equal(response.status, remaining ? 401 : 403)
    assert.deepEqual(await response.json(), remaining ? { remaining } : { locked: true })
  }
  assert.deepEqual(await status(auth), { authenticated: false, locked: true })
  assert.equal((await request('/letter', auth)).status, 404)
  assert.equal((await request('/invite', '', { token })).status, 403)
  const other = openStore(settings.dbPath)
  try {
    assert.equal(other.list()[0].failures, 5)
    assert.equal(other.invite(token).locked, true)
    other.reset(id)
  } finally {
    other.close()
  }
  assert.equal((await request('/letter', auth)).status, 404)
  assert.equal((await unlock(await exchange(token))).status, 200)
})

test('simultaneous incorrect submissions from distinct sessions commit exactly five failures', async (t) => {
  const { store, request, exchange, unlock, status } = await setup(t)
  const { token } = await store.create(fixtureCode)
  const cookies = await Promise.all(Array.from({ length: 6 }, () => exchange(token)))
  const results = await Promise.all(cookies.map((c) => unlock(c, wrongCode).then((r) => r.json())))
  assert.deepEqual(results.map((r) => r.remaining ?? 0).sort(), [0, 0, 1, 2, 3, 4])
  assert.equal(store.list()[0].failures, 5)
  for (const cookie of cookies) {
    assert.deepEqual(await status(cookie), { authenticated: false, locked: true })
    assert.equal((await unlock(cookie)).status, 403)
    assert.equal((await request('/letter', cookie)).status, 404)
  }
})

test('a concurrent owner revocation invalidates pending scrypt and existing authorized sessions', async (t) => {
  const { store, request, exchange, unlock, status } = await setup(t)
  const { id, token } = await store.create(fixtureCode)
  const auth = session(await unlock(await exchange(token)))
  const pending = store.invite(token).session
  const signingIn = store.unlock(pending.id, fixtureCode)
  store.revoke(id)
  assert.deepEqual(await signingIn, { locked: true })
  assert.deepEqual(store.status(pending.id), { authenticated: false, locked: true })
  assert.deepEqual(await status(auth), { authenticated: false, locked: true })
  assert.equal((await request('/letter', auth)).status, 404)
  assert.throws(() => store.reset(id), /revoked/)
})

test('TLS policy, secure host cookies and rate limiting behind a local proxy', async (t) => {
  assert.throws(() => config({ NODE_ENV: 'production' }), /HTTPS/)
  assert.throws(() => config({ ORIGIN: 'https://example.org', HOST: '0.0.0.0' }), /loopback/)
  assert.throws(() => config({ NODE_ENV: 'production', ORIGIN: 'https://example.org' }), /LETTER_PATH/)
  const { request, store } = await setup(t, true)
  assert.equal((await request('/', '', undefined, { 'x-forwarded-proto': 'http' })).status, 403)
  const { token } = await store.create(fixtureCode)
  const res = await request('/invite', '', { token })
  assert.match(
    res.headers.get('set-cookie'),
    /^__Host-session=.*Path=\/; Max-Age=1800; SameSite=Strict; HttpOnly; Secure$/,
  )
  assert.match(res.headers.get('strict-transport-security'), /max-age/)
  for (let i = 0; i < 16; i++) assert.equal((await request('/unlock', '', { code: wrongCode })).status, 403)
  const limited = await request('/unlock', session(res), { code: wrongCode })
  assert.equal(limited.status, 429)
  assert.ok(Number(limited.headers.get('retry-after')) > 0)
  assert.equal(store.list()[0].failures, 0)
})

test('owner CLI persists invitations across processes and atomically replaces an old link', async (t) => {
  const dir = await sandbox(t)
  const db = join(dir, 'db.sqlite')
  const owner = (...args) =>
    promisify(execFile)(process.execPath, ['server/owner.mjs', ...args], {
      env: {
        NODE_ENV: 'test',
        DATABASE_PATH: db,
        DEV_CODE: fixtureCode,
        ORIGIN: 'http://127.0.0.1:3000',
      },
    }).then((r) => r.stdout.trim())
  assert.match(await owner('--help'), /eight ASCII digits/)
  const first = new URL(await owner('create')).hash.slice(1)
  assert.match(await owner('list'), /active/)
  const replacement = new URL(await owner('replace', '1')).hash.slice(1)
  assert.notEqual(first, replacement)
  const store = openStore(db)
  try {
    assert.equal(store.invite(first).locked, true)
    assert.equal(store.invite(replacement).locked, false)
    await owner('reset', '2')
    await owner('revoke', '2')
    assert.equal(store.invite(replacement).locked, true)
  } finally {
    store.close()
  }
})
