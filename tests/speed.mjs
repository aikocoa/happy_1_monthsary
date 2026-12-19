import { chromium } from 'playwright'
import { openStore } from '../server/store.mjs'
import { createApp } from '../server/http.mjs'
import { config } from '../server/config.mjs'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
const settings = config({ NODE_ENV: 'test' })
const store = openStore(':memory:')
const app = createApp(settings, store)
app.listen(0, '127.0.0.1')
await once(app, 'listening')
settings.site.port = app.address().port
const { token } = await store.create('01234567')
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 980, height: 760 } })
  page.on('console', (m) => console.log(m.text().slice(0, 160)))
  await page.goto(settings.site.origin + '/#' + token)
  await page.locator('#access').waitFor()
  await page.keyboard.type('01234567')
  await page.locator('canvas').waitFor()
  await page.waitForTimeout(1200)
  async function measure() {
    const data = await page.evaluate(async () => {
      const samples = []
      for (let i = 0; i < 10; i++) {
        await new Promise(requestAnimationFrame)
        samples.push(performance.now())
      }
      return samples.map((x, i) => Math.round(x - samples[i - 1])).slice(1)
    })
    console.log('ms per frame', data, 'average fps', (1000 * data.length) / data.reduce((n, x) => n + x))
  }
  await measure()
  await page.locator('#skip').evaluate((b) => b.click())
  await page.locator('#again').evaluate((b) => b.click())
  await page.locator('#reset').waitFor()
  await page.keyboard.press('ArrowLeft')
  await measure()
} finally {
  await browser.close()
  app.close()
  store.close()
}
