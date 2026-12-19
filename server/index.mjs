import { access } from 'node:fs/promises'
import { join } from 'node:path'
import { loadConfig } from './config.mjs'
import { createApp } from './http.mjs'
import { openStore } from './store.mjs'

const settings = loadConfig()
await access(settings.letterPath)
await access(join(settings.dist, 'index.html'))

const store = openStore(settings.dbPath)
const app = createApp(settings, store)
app.listen(settings.port, settings.host, () => {
  console.log(`Listening on ${settings.site.origin}`)
})
function stop() {
  app.close(() => store.close())
}
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
