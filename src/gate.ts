import './gate.css'

const gate = document.querySelector<HTMLElement>('#gate')!
const access = document.querySelector<HTMLElement>('#access')!
const keypad = document.querySelector<HTMLElement>('#keypad')!
const dots = document.querySelector<HTMLElement>('#dots')!
const progress = document.querySelector<HTMLElement>('#progress')!
const notice = document.querySelector<HTMLElement>('#notice')!
const retry = document.querySelector<HTMLButtonElement>('#retry')!
const erase = document.createElement('button')
const length = 8
let token = location.hash.slice(1)
if (token) history.replaceState(null, '', '/')

type GateState =
  | 'LOCKED'
  | 'AUTHENTICATING'
  | 'AUTHENTICATION_FAILED'
  | 'INVITATION_LOCKED'
  | 'INTRO_TRANSITION'
let state: GateState = 'LOCKED'
let digits = ''

function ready() {
  return !access.hidden && (state === 'LOCKED' || state === 'AUTHENTICATION_FAILED')
}

function display() {
  dots.querySelectorAll('i').forEach((dot, i) => dot.classList.toggle('filled', i < digits.length))
  progress.textContent = digits.length + ' of ' + length + ' digits entered'
  erase.disabled = !digits.length || !ready()
}

function enter(next: GateState, message = '') {
  state = next
  notice.textContent = message
  keypad.inert = !ready()
  if (next === 'INVITATION_LOCKED') {
    access.hidden = true
    document.getElementById('unavailable')!.hidden = false
  }
  display()
}

async function request(path: string, data?: object) {
  const res = await fetch(
    path,
    data
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
          body: JSON.stringify(data),
        }
      : {},
  )
  if (res.status === 429) throw Error('Please wait a moment and try again.')
  if (![200, 401, 403].includes(res.status)) throw Error()
  return res.json()
}

async function reveal() {
  enter('INTRO_TRANSITION')
  gate.classList.add('leaving')
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    await new Promise((resolve) => setTimeout(resolve, 960))
  }
  gate.hidden = true
  try {
    const style = document.createElement('link')
    style.rel = 'stylesheet'
    style.href = '/art.css'
    const styled = new Promise((resolve, reject) => {
      style.onload = resolve
      style.onerror = reject
    })
    document.head.append(style)
    const path = '/art.js'
    const [art] = await Promise.all([import(/* @vite-ignore */ path), styled])
    await art.start()
  } catch {
    location.replace('/fallback')
  }
}
async function submit() {
  enter('AUTHENTICATING')
  try {
    const result = await request('/unlock', { code: digits })
    digits = ''
    if (result.ok) return reveal()
    if (result.locked || !result.remaining) return enter('INVITATION_LOCKED')
    const n = result.remaining
    enter(
      'AUTHENTICATION_FAILED',
      'Incorrect code. ' + n + (n === 1 ? ' attempt' : ' attempts') + ' remaining.',
    )
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
      dots.animate(
        [0, -7, 6, -4, 3, 0].map((x) => ({ transform: 'translateX(' + x + 'px)' })),
        300,
      )
  } catch (err) {
    digits = ''
    enter(
      'AUTHENTICATION_FAILED',
      err instanceof Error && err.message.startsWith('Please wait')
        ? err.message
        : 'Connection unavailable. Please try again.',
    )
  }
}

function press(key: string) {
  if (!ready()) return
  if (key === 'Backspace' || key === 'Delete') digits = digits.slice(0, -1)
  else if (/^[0-9]$/.test(key)) digits += key
  else return
  notice.textContent = ''
  if (digits.length === length) void submit()
  else display()
}

// No input element, autofill prompt or on-screen system keyboard.
function showKeypad() {
  for (let i = 0; i < length; i++) dots.append(document.createElement('i'))
  const letters = ['', '\u00a0', 'ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ']
  for (const digit of '1234567890') {
    const key = document.createElement('button')
    key.dataset.digit = digit
    key.setAttribute('aria-label', digit)
    key.textContent = digit
    if (digit !== '0') {
      const subtitle = document.createElement('small')
      subtitle.textContent = letters[Number(digit)]
      key.append(subtitle)
    }
    key.onclick = () => press(digit)
    keypad.append(key)
  }
  erase.id = 'delete'
  erase.setAttribute('aria-label', 'Delete last digit')
  erase.innerHTML =
    '<svg viewBox="0 0 30 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3h13a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H12a4 4 0 0 1-3-1.4L2 12l7-7.6A4 4 0 0 1 12 3Z"/><path d="m14 8 8 8m0-8-8 8"/></svg>'
  erase.onclick = () => press('Backspace')
  keypad.append(erase)
  window.addEventListener('keydown', (e) => {
    if (!ready() || e.ctrlKey || e.metaKey || e.altKey || !/^(?:[0-9]|Backspace|Delete)$/.test(e.key))
      return
    e.preventDefault()
    if (!e.repeat) press(e.key)
  })
  access.hidden = false
  enter('LOCKED')
}

async function prepare() {
  retry.hidden = true
  try {
    if (token) {
      const result = await request('/invite', { token })
      token = ''
      if (!result.ok) return enter('INVITATION_LOCKED')
    }
    const s = await request('/status')
    if (s.authenticated) return reveal()
    if (!s.pending || s.locked) return enter('INVITATION_LOCKED')
    showKeypad()
  } catch {
    retry.hidden = false
  }
}
retry.onclick = prepare
window.addEventListener('hashchange', () => {
  if (location.hash) location.reload()
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
void prepare()
