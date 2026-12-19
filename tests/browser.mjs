import { chromium } from 'playwright'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { PNG } from 'pngjs'
import { openStore } from '../server/store.mjs'
import { config } from '../server/config.mjs'
import { createApp } from '../server/http.mjs'

const priv = process.env.TEST_LETTER_PATH
const root = await mkdtemp('.private-test-')
const settings = config({ NODE_ENV: 'test', DATABASE_PATH: join(root, 'test.sqlite'), LETTER_PATH: priv })
const store = openStore(settings.dbPath)
const app = createApp(settings, store)
app.listen(0, '127.0.0.1')
await once(app, 'listening')
settings.site.port = app.address().port
const code = String(10000000 + (randomBytes(4).readUInt32BE() % 90000000))
const { token } = await store.create(code)
const target = settings.site.origin + '/#' + token
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
})
const errors = []
await mkdir('results', { recursive: true })
async function enter(options = {}, noGL = false) {
  const page = await browser.newPage(options)
  page.setDefaultTimeout(12000)
  page.on('pageerror', (err) => {
    errors.push(err.message)
    console.error(err.message)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().includes('404')) {
      errors.push(msg.text())
      console.log(msg.text())
    }
  })
  const requests = []
  page.on('request', (r) => requests.push(new URL(r.url()).pathname))
  await page.addInitScript((noGL) => {
    if (noGL) HTMLCanvasElement.prototype.getContext = () => null
    // Run RAF and state updates using a deterministic test clock. Send
    // the final tick in each batch to the GPU for the visual checks.
    let time = 100,
      id = 0
    const callbacks = new Map()
    window.requestAnimationFrame = (fn) => {
      callbacks.set(++id, fn)
      return id
    }
    window.cancelAnimationFrame = (k) => callbacks.delete(k)
    window.tick = (n = 1, dt = 250) => {
      for (let i = 0; i < n; i++) {
        window.paint = i === n - 1
        time += dt
        const arr = Array.from(callbacks.values())
        callbacks.clear()
        arr.forEach((fn) => fn(time))
      }
    }
    const gl = WebGL2RenderingContext.prototype
    const names = new WeakMap()
    const find = gl.getUniformLocation
    gl.getUniformLocation = function (program, name) {
      const loc = find.call(this, program, name)
      if (loc) names.set(loc, name)
      return loc
    }
    for (const method of ['uniformMatrix4fv', 'uniform4fv', 'uniform1i']) {
      const save = gl[method]
      gl[method] = function (...args) {
        const key = names.get(args[0])
        if (key === 'flowers[0]') window.pulses = Array.from(args[1]).filter((_, k) => k % 4 === 3)
        if (key === 'activeCount') window.instances = args[1]
        if (key === 'modelViewMatrix' || key === 'projectionMatrix') window[key] = Array.from(args[2])
        return save.apply(this, args)
      }
    }
    const draw = gl.drawElementsInstanced
    gl.drawElementsInstanced = function (...args) {
      window.glyphs = window.instances
      if (window.paint) return draw.apply(this, args)
    }
  }, noGL)
  await page.goto(target)
  await page.locator('#access').waitFor()
  assert.equal(new URL(page.url()).hash, '')
  assert.ok(!requests.some((path) => path === '/letter' || path.startsWith('/art')))
  assert.equal(await page.locator('h1').textContent(), 'Enter access code')
  if (!priv)
    await page.screenshot({ path: options.isMobile ? 'results/gate-phone.png' : 'results/gate.png' })
  assert.equal(await page.locator('#keypad [data-digit]').count(), 10)
  assert.equal(await page.locator('input').count(), 0)
  const tap = async (selector) => {
    const box = await page.locator(selector).boundingBox()
    assert.ok(box && box.width >= 44 && box.height >= 44)
    const pointer = options.hasTouch ? page.touchscreen : page.mouse
    const point = [box.x + box.width / 2, box.y + box.height / 2]
    if (options.hasTouch) await pointer.tap(...point)
    else await pointer.click(...point)
  }
  const key = (n) => tap('[data-digit="' + n + '"]')
  await key('0')
  await tap('#delete')
  assert.equal(await page.locator('#dots i.filled').count(), 0)
  for (const digit of code.slice(0, -1)) await key(digit)
  assert.equal(await page.locator('#dots i.filled').count(), 7)
  assert.ok(!requests.includes('/unlock'))
  await key(code.at(-1))
  await page.waitForFunction(
    () => document.querySelector('#stage') || document.querySelector('article'),
    null,
    { polling: 100 },
  )
  assert.equal(requests.filter((path) => path === '/unlock').length, 1)
  return page
}
async function tick(page, count = 1, dt = 250) {
  await page.evaluate(([n, step]) => window.tick(n, step), [count, dt])
}
async function capture(page, name) {
  const img = await page.screenshot({ path: priv ? undefined : 'results/' + name + '.png' })
  const pixels = PNG.sync.read(img)
  let lit = 0
  for (let i = 0; i < pixels.data.length; i += 4) if (pixels.data[i] > 35) lit++
  const coverage = lit / (pixels.width * pixels.height)
  console.log(
    name,
    'lit %',
    (coverage * 100).toFixed(2),
    'instances',
    await page.evaluate(() => window.glyphs),
  )
  return coverage
}
async function exact(page) {
  await page.locator('#letter.landed').waitFor()
  const article = page.locator('article')
  const str = await article.textContent()
  const expected = await readFile(settings.letterPath, 'utf8')
  assert.ok(str === expected, 'Displayed text and source differ')
  assert.ok(await article.evaluate((a) => getComputedStyle(a).userSelect !== 'none'))
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight))
  assert.ok(await page.evaluate(() => scrollY > 0))
  console.log('Exact native text and scrolling verified', Buffer.byteLength(str), 'bytes')
}
const phone = {
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 2,
}
const desktop = { viewport: { width: 1160, height: 880 } }
try {
  {
    for (const fragment of ['', '/#' + 'A'.repeat(43)]) {
      const outsider = await browser.newPage()
      await outsider.goto(settings.site.origin + fragment)
      await outsider.locator('#unavailable').waitFor()
      assert.equal(await outsider.locator('#keypad button').count(), 0)
      assert.equal((await outsider.request.get(settings.site.origin + '/letter')).status(), 404)
      await outsider.close()
    }
    const temporary = await store.create(code)
    for (let n = 4; n >= 0; n--) {
      const tab = await browser.newPage()
      await tab.goto(settings.site.origin + '/#' + temporary.token)
      await tab.locator('#access').waitFor()
      await tab.keyboard.type('123')
      await tab.keyboard.press('Backspace')
      assert.equal(await tab.locator('#dots i.filled').count(), 2)
      await tab.reload()
      await tab.locator('#access').waitFor()
      assert.equal(await tab.locator('#dots i.filled').count(), 0)
      await tab.keyboard.type('00000000')
      if (n) {
        await tab
          .getByText('Incorrect code. ' + n + ' attempt' + (n === 1 ? '' : 's') + ' remaining.')
          .waitFor()
      } else {
        await tab.locator('#unavailable').waitFor()
        await tab.reload()
        await tab.locator('#unavailable').waitFor()
        assert.equal((await tab.locator('body').innerText()).trim(), 'Access unavailable.')
      }
      await tab.close()
    }
    console.log('Shared lockout verified in five isolated contexts and after refresh')
    const page = await enter(desktop)
    await page.waitForTimeout(700)
    await tick(page, 14)
    assert.ok((await capture(page, '01-field')) > 0.0005)
    await page.evaluate(async () => {
      const c = document.querySelector('canvas')
      const ext = c.getContext('webgl2').getExtension('WEBGL_lose_context')
      if (!ext) throw Error('WebGL reset simulation unavailable')
      const event = (name) => new Promise((resolve) => c.addEventListener(name, resolve, { once: true }))
      const lost = event('webglcontextlost')
      ext.loseContext()
      await lost
      await new Promise((resolve) => setTimeout(resolve, 120))
      const restored = event('webglcontextrestored')
      ext.restoreContext()
      await restored
    })
    await tick(page)
    assert.ok(await page.locator('#next').isVisible())
    const click = (selector) => page.locator(selector).evaluate((b) => b.click())
    await click('#next')
    let time = 0
    async function until(seconds, name) {
      await tick(page, Math.round((seconds - time) * 4))
      time = seconds
      if (name) assert.ok((await capture(page, name)) > 0.0005)
    }
    await until(7, '02-growth')
    await page.locator('#next').waitFor({ state: 'hidden' })
    await until(15, '03-buds')
    await until(23, '04-bloom')
    await until(30, '05-wrap')
    await until(37, '06-bow')
    await until(41)
    await page.waitForTimeout(1050)
    assert.ok((await capture(page, '07-front')) > 0.12)
    assert.ok(await page.locator('#reset').isVisible())
    const projection = () => page.evaluate(() => window.projectionMatrix[0])
    const pose = () => page.evaluate(() => window.modelViewMatrix)
    const initialZoom = await projection()
    const home = await pose()
    await page.mouse.click(590, 334)
    await tick(page, 3)
    await capture(page, '08-touch')
    const pulses = await page.evaluate(() => window.pulses)
    assert.equal(pulses.filter((t) => t > 0).length, 1, 'A tap should animate one flower')
    function distance(view) {
      return Math.max(...view.map((v, i) => Math.abs(v - home[i])))
    }
    for (const [label, key, n] of [
      ['side', 'ArrowRight', 6],
      ['back', 'ArrowRight', 6],
      ['left', 'ArrowRight', 6],
      ['front-again', 'ArrowRight', 6],
      ['above', 'ArrowUp', 5],
      ['below', 'ArrowDown', 9],
    ]) {
      for (let i = 0; i < n; i++) await page.keyboard.press(key)
      await tick(page, 4)
      assert.ok((await capture(page, '09-' + label)) > 0.05)
      if (label === 'front-again') assert.ok(distance(await pose()) < 0.01)
      else assert.ok(distance(await pose()) > 0.25)
    }
    await click('#reset')
    await tick(page, 4)
    assert.ok(distance(await pose()) < 0.01)
    await page.mouse.move(570, 330)
    await page.mouse.down()
    await page.mouse.move(695, 354, { steps: 4 })
    await page.mouse.up()
    await tick(page, 2)
    assert.ok(distance(await pose()) > 0.08)
    assert.deepEqual(
      await page.evaluate(() => window.pulses),
      pulses,
      'Dragging should not animate a flower',
    )
    await click('#reset')
    await tick(page, 4)
    await page.mouse.move(544, 309)
    await page.mouse.wheel(0, -500)
    await page.waitForTimeout(120)
    await tick(page, 5)
    await capture(page, '10-lilies')
    await page.mouse.wheel(0, -900)
    await page.waitForTimeout(120)
    await tick(page, 7)
    await capture(page, '11-zoom')
    await page.mouse.wheel(0, -500)
    await page.waitForTimeout(120)
    await tick(page, 4)
    await capture(page, '12-micro')
    assert.ok(Math.abs((await projection()) / initialZoom - 24) < 0.01, 'Wheel zoom should reach 24x')
    await click('#next')
    time = 0
    await until(4, '13-release')
    assert.ok(distance(await pose()) < 0.01)
    assert.ok(Math.abs((await projection()) / initialZoom - 1) < 0.01)
    await until(9, '14-gather')
    await until(13, '15-title')
    await until(18.5, '16-fireworks')
    await until(29.75, '17-cloud')
    await until(36.25, '18-daylight')
    await until(40.25, '19-landing')
    await until(41.75, '20-reading')
    await exact(page)
    const match = await page.evaluate(() => document.querySelector('article').textContent)
    const fallbackText = await page.evaluate(async () => {
      const response = await fetch('/fallback')
      return new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('article')
        .textContent
    })
    assert.ok(match === fallbackText, 'HTML fallback changed the letter')
    await page.close()
    const mobile = await enter(phone)
    await mobile.waitForTimeout(700)
    await tick(mobile, 14)
    await mobile.locator('#skip').evaluate((b) => b.click())
    await exact(mobile)
    await mobile.locator('#again').evaluate((b) => b.click())
    await mobile.waitForTimeout(1100)
    await tick(mobile, 1, 17)
    await mobile.waitForTimeout(1000)
    assert.ok((await capture(mobile, '21-phone')) > 0.05)
    const mobileZoom = await mobile.evaluate(() => window.projectionMatrix[0])
    const session = await mobile.context().newCDPSession(mobile)
    async function touch(type, coords) {
      await session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: coords.map(([x, y], id) => ({ x, y, id })),
      })
    }
    await touch('touchStart', [
      [160, 383],
      [210, 383],
    ])
    await touch('touchMove', [
      [72, 383],
      [298, 383],
    ])
    await touch('touchEnd', [])
    await tick(mobile, 4)
    assert.ok((await capture(mobile, '22-pinch')) > 0.25)
    assert.ok((await mobile.evaluate(() => window.projectionMatrix[0])) > mobileZoom * 3)
    assert.ok((await mobile.evaluate(() => window.pulses)).every((t) => t < 0))
    await mobile.locator('#next').evaluate((b) => b.click())
    await tick(mobile, 52)
    await capture(mobile, '23-phone-title')
    await tick(mobile, 109)
    await capture(mobile, '24-phone-landing')
    await tick(mobile, 6)
    await exact(mobile)
    await mobile.close()
    for (const disabled of [true, false]) {
      const fallback = await enter({ ...phone, reducedMotion: 'reduce' }, disabled)
      await exact(fallback)
      await fallback.close()
    }
    assert.deepEqual(errors, [])
  }
} finally {
  await browser.close()
  app.close()
  store.close()
  await rm(root, { recursive: true, force: true })
}
