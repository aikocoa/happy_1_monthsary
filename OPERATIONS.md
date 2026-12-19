# Operating the private invitation

Use Node 24 or later. Run commands from the repository root. Only the Node server may serve this site. Never expose the checkout, a development server or `dist` directly through a web server or static host.

## Local rehearsal

```sh
npm ci
npm run build
npm test
node server/owner.mjs --help
DEV_CODE=01234567 node server/owner.mjs create
npm start
```

The example code is fictional. Open the private URL printed by the owner command, including its fragment, and enter that same test code. The bare origin has no invitation attached. Defaults use HTTP on the IPv4 loopback address, a fictional UTF-8 letter in `fixtures/development.txt` and a local SQLite file in `.private/`. Keep development credentials and the development database separate from production. To change local defaults, copy `.env.example` to `.env`. Shell variables take precedence. Resolve relative paths from the repository root.

## Private deployment

1. Build on a trusted machine with `npm ci && npm run build`. Copy `dist/` and `server/` to a dedicated service account's private application directory. The runtime uses only built-in Node modules. Use a dedicated neutral hostname and a trusted HTTPS certificate.
2. Under the service account, create a persistent directory such as `/srv/private-data` with mode 0700. Keep the exact UTF-8 letter there, with mode 0600. Copy it byte-for-byte using a private channel. Keep it out of source control, build inputs, web roots and public artifacts. Every invitation on an instance authorizes this one file.
3. Set the following environment variables for both the server and owner commands. Use the actual HTTPS origin without a path. A file named `.env` at the application root also works. Remove any development code setting.

```dotenv
NODE_ENV=production
HOST=127.0.0.1
PORT=3000
ORIGIN=https://private.example.org
DATABASE_PATH=/srv/private-data/invitations.sqlite
LETTER_PATH=/srv/private-data/content.txt
```

4. Run `node server/index.mjs` under supervision as the service account. Use one server process and a durable local filesystem that supports SQLite locking. The app applies the versioned schema automatically on startup. The owner tool uses the same schema. Keep SQLite, WAL and shared-memory files private. Protect backups with the same controls as the source. Restoring an old database can undo lockouts and revocations. Revoke stale invitations after restoring one.
5. Terminate TLS on the same trusted host. Proxy **all** paths without rewriting them. Preserve Host, overwrite forwarded protocol and real client IP, and keep the Node port inaccessible from outside. Avoid shared hosts with untrusted local users. Disable response caching, request logging, body capture, analytics and error reporting that collects credentials. For example, adapt this Caddy configuration to the chosen hostname.

```caddy
private.example.org {
    reverse_proxy 127.0.0.1:3000 {
        header_up X-Forwarded-Proto {scheme}
        header_up X-Real-IP {remote_host}
    }
}
```

6. Verify the HTTPS gate from a fresh browser. Confirm protected URLs return 404 before sign-in. Test with a temporary invitation and a fictional letter on a separate staging instance first. Create the real invitation from the private server terminal after deploying the real content.

## Owner operations

Use an authenticated shell with permission to access the private database. There is no administration endpoint. Run these commands in a private Bash terminal without command tracing, recording, output logging or CI capture. Use exactly eight digits, including any leading zeros. For a calendar date use MMDDYYYY without spaces or separators. The keypad submits automatically on the eighth digit. The delete key corrects a partial entry. Short entries do not use an attempt.

```bash
read -r -s -p 'Code: ' private_code
echo
printf '%s\n' "$private_code" | node server/owner.mjs create
unset private_code
```

The URL prints once and cannot be recovered from the database. Deliver the complete link privately and communicate the format through a separate channel. The fragment is stripped by the page and submitted in a same-origin POST. Treat it as a credential, including in clipboard contents and message histories.

```sh
node server/owner.mjs list
node server/owner.mjs reset 1
node server/owner.mjs revoke 1
```

Run only the desired operation, replacing `1` with the correct record ID from `list`. Reset clears the failure count and invalidates all sessions for that link. Revoke permanently invalidates the link and its sessions. For a lost or exposed link, use the hidden-input sequence above with `replace 1` in place of `create` to atomically revoke the old invitation and issue a new one. A revoked ID cannot be reset.

## Protection and limits

- Invitations and session cookies use independent 256-bit random values. SQLite stores their SHA-256 verifiers and a separately salted scrypt code verifier. Codes and invitation tokens never enter the client build.
- The fifth incorrect code permanently locks that invitation until owner intervention. Earlier failures persist across successful entries. The server checks the session again in a write transaction after scrypt. Lockout and revocation also block subsequent reads by existing sessions.
- Pending sessions expire after 30 minutes. Successful verification rotates the cookie for an eight-hour session. HTTPS cookies use the host-only prefix, Secure, HttpOnly and SameSite Strict. POSTs require a matching Origin, JSON and a custom header. Rate limits are 60 exchanges and 16 unlock requests per client IP per minute, plus six simultaneous scrypt checks per process. Only these temporary traffic limits reset on server restart.
- No server can retract content already delivered to an authenticated browser. Protect the recipient's device, terminal history, private files and server access accordingly. Use `/fallback` while authenticated if rendering fails.
