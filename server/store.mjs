import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'

const derive = promisify(scrypt)
const ttl = { pending: 30 * 60, authenticated: 8 * 3600 }
const token = () => randomBytes(32).toString('base64url')
const verifier = (value) => createHash('sha256').update(value).digest()
const key = (code, salt) =>
  derive(code, salt, 32, {
    N: 32768,
    r: 8,
    p: 3,
    maxmem: 64 * 1024 * 1024,
  })
const unavailable = (row) => !row || !!row.revoked || row.failures >= 5
export const validCode = (value) => typeof value === 'string' && /^[0-9]{8}$/.test(value)

function migrate(db) {
  const { user_version: version } = db.prepare('PRAGMA user_version').get()
  if (version === 1) return
  if (version !== 0) throw new Error('Unsupported invitation database version')
  db.exec(`
    CREATE TABLE invitations (
      id INTEGER PRIMARY KEY,
      verifier BLOB UNIQUE NOT NULL,
      salt BLOB NOT NULL,
      passkey BLOB NOT NULL,
      failures INTEGER NOT NULL DEFAULT 0 CHECK (failures BETWEEN 0 AND 5),
      revoked INTEGER NOT NULL DEFAULT 0 CHECK (revoked IN (0, 1)),
      created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) STRICT;
    CREATE TABLE sessions (
      verifier BLOB PRIMARY KEY,
      invitation INTEGER NOT NULL REFERENCES invitations(id),
      authenticated INTEGER NOT NULL CHECK (authenticated IN (0, 1)),
      expires INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX session_expiry ON sessions(expires);
    CREATE INDEX session_invitation ON sessions(invitation);
    PRAGMA user_version = 1;
  `)
}

export function openStore(path) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(path, { timeout: 5000 })
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL')

  // Never yield from inside a transaction. A second process (including the
  // owner CLI) cannot modify the invitation between final check and commit.
  function atomic(run) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = run()
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  atomic(() => migrate(db))
  const lookup = db.prepare(`
    SELECT i.*, s.authenticated
    FROM sessions s JOIN invitations i ON s.invitation = i.id
    WHERE s.verifier = ? AND s.expires > ?
  `)
  const read = (id) => id && lookup.get(verifier(id), Date.now())
  function issue(invitation, authenticated) {
    const id = token()
    const age = authenticated ? ttl.authenticated : ttl.pending
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(
      verifier(id),
      invitation,
      Number(authenticated),
      Date.now() + age * 1000,
    )
    return { id, age }
  }

  function change(id, revoke) {
    const result = db
      .prepare(
        `UPDATE invitations SET ${revoke ? 'revoked = 1' : 'failures = 0'}
      WHERE id = ? AND revoked = 0`,
      )
      .run(id)
    if (!result.changes) throw new Error('Unknown or revoked invitation')
    // Keep revoked rows long enough for /status to show the locked state.
    if (!revoke) db.prepare('DELETE FROM sessions WHERE invitation = ?').run(id)
  }

  return {
    async create(code, replaceId) {
      if (!validCode(code)) throw new Error('Code must contain exactly eight ASCII digits')
      const secret = token()
      const salt = randomBytes(16)
      const passkey = await key(code, salt)
      return atomic(() => {
        if (replaceId !== undefined) change(replaceId, true)
        const result = db
          .prepare('INSERT INTO invitations (verifier, salt, passkey) VALUES (?, ?, ?)')
          .run(verifier(secret), salt, passkey)
        return { id: result.lastInsertRowid, token: secret }
      })
    },
    reset: (id) => atomic(() => change(id, false)),
    revoke: (id) => atomic(() => change(id, true)),
    list: () => db.prepare('SELECT id, created, failures, revoked FROM invitations ORDER BY id').all(),
    status(id) {
      const row = read(id)
      if (unavailable(row)) return { authenticated: false, locked: !!row }
      if (row.authenticated) return { authenticated: true, locked: false }
      return { authenticated: false, locked: false, pending: true }
    },
    invite(secret, previous) {
      return atomic(() => {
        const row = db
          .prepare('SELECT id, failures, revoked FROM invitations WHERE verifier = ?')
          .get(verifier(secret))
        if (!row) return null
        db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now())
        if (previous) db.prepare('DELETE FROM sessions WHERE verifier = ?').run(verifier(previous))
        return { session: issue(row.id, false), locked: unavailable(row) }
      })
    },
    async unlock(id, code) {
      if (!validCode(code)) throw new Error('Code must contain exactly eight ASCII digits')
      const initial = read(id)
      if (unavailable(initial) || initial.authenticated) return { locked: true }
      const matches = timingSafeEqual(await key(code, initial.salt), initial.passkey)
      // Re-check after asynchronous scrypt. Another request may have spent
      // the last attempt or the owner may have reset or revoked access.
      return atomic(() => {
        const row = read(id)
        if (unavailable(row) || row.authenticated) return { locked: true }
        if (!matches) {
          db.prepare('UPDATE invitations SET failures = failures + 1 WHERE id = ?').run(row.id)
          const remaining = 4 - row.failures
          return remaining ? { remaining } : { locked: true }
        }
        db.prepare('DELETE FROM sessions WHERE verifier = ?').run(verifier(id))
        return { session: issue(row.id, true) }
      })
    },
    close: () => db.close(),
  }
}
