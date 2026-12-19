import { loadConfig } from './config.mjs'
import { openStore } from './store.mjs'

const usage = `Usage: node server/owner.mjs <command> [id]
  create        Issue a new invitation and print its private URL once
  list          Show record IDs, creation times (UTC) and attempt states
  reset ID      Clear failures and expire all sessions for an active link
  revoke ID     Revoke the link permanently, including existing sessions
  replace ID    Revoke the link and print a new invitation URL once

For create and replace, pipe exactly eight ASCII digits via stdin on one line.
Development only: DEV_CODE can supply it instead. Never use command arguments
for secrets. Store this command's output privately. See OPERATIONS.md.`

async function readCode(production) {
  if (!production && process.env.DEV_CODE) return process.env.DEV_CODE
  if (process.stdin.isTTY) throw new Error('Pipe the code via stdin to avoid terminal echo. See --help.')
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
    .decode(Buffer.concat(chunks))
    .replace(/\r?\n$/, '')
}

async function run([action, number, ...rest]) {
  if (['--help', '-h'].includes(action)) return console.log(usage)
  const requiresID = ['revoke', 'replace', 'reset'].includes(action)
  if (
    rest.length ||
    (requiresID
      ? !/^[1-9]\d*$/.test(number) || !Number.isSafeInteger(+number)
      : number !== undefined || !['create', 'list'].includes(action))
  ) {
    throw new Error(usage)
  }
  const settings = loadConfig()
  const store = openStore(settings.dbPath)
  try {
    if (action === 'list') {
      for (const row of store.list()) {
        const state = row.revoked ? 'revoked' : row.failures >= 5 ? 'locked' : 'active'
        console.log(`${row.id}\t${row.created}\t${state}\t${row.failures}/5 failures`)
      }
    } else if (action === 'create' || action === 'replace') {
      const code = await readCode(settings.production)
      const { token } = await store.create(code, requiresID ? +number : undefined)
      console.log(`${settings.site.origin}/#${token}`)
    } else {
      store[action](+number)
    }
  } finally {
    store.close()
  }
}
run(process.argv.slice(2)).catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
