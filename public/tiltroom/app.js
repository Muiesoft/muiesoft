const $ = (id) => document.getElementById(id)
const root = $('tiltroom')
const lobby = $('lobby')
const arena = $('arena')
const finale = $('finale')
const seatsEl = $('seats')
const betsEl = $('bets')
const boardEl = $('board')
const dock = $('dock')
const banner = $('banner')
const statusEl = $('status')
const logEl = $('log')
const sit = $('sit')
const SUIT = { s: '♠', h: '♥', d: '♦', c: '♣' }
const POS = {
  2: [[50, 86], [50, 15]],
  6: [[50, 87], [15, 71], [15, 31], [50, 14], [85, 31], [85, 71]],
}
const POS_M = {
  2: [[50, 85], [50, 16]],
  6: [[50, 80], [17, 70], [17, 32], [50, 15], [83, 32], [83, 70]],
}
const BET = {
  2: [[50, 68], [50, 30]],
  6: [[50, 67], [28, 64], [28, 40], [50, 29], [72, 40], [72, 64]],
}
const BET_S = {
  2: [[50, 64], [50, 30]],
  6: [[50, 64], [28, 62], [28, 40], [50, 29], [72, 40], [72, 62]],
}
const BET_M = {
  2: [[50, 66], [50, 33]],
  6: [[50, 62], [28, 64], [28, 42], [50, 28], [72, 42], [72, 64]],
}

function compact() {
  return innerWidth <= 760 || innerHeight <= 500
}

function seatPos(n) {
  if (!compact()) return POS[n]
  if (seatsEl.children.length === n && $('felt').clientHeight > 40) return compactPos(n)
  return POS_M[n]
}

function betPos(n) {
  if (compact()) {
    if (seatsEl.children.length === n && $('felt').clientHeight > 40) return compactBet(n)
    return BET_M[n]
  }
  if (innerHeight <= 800) return BET_S[n]
  return BET[n]
}

function compactPos(n) {
  const felt = $('felt')
  const w = Math.max(felt.clientWidth, 1)
  const h = Math.max(felt.clientHeight, 1)
  const hero = seatsEl.children[0]
  const side = seatsEl.children[1] || hero
  const hh = ((hero && hero.offsetHeight) || 118) / 2
  const sw = ((side && side.offsetWidth) || 96) / 2
  const sh = ((side && side.offsetHeight) || 88) / 2
  const x = Math.min(22, Math.max(14, ((sw + 6) / w) * 100))
  const top = Math.min(42, ((sh + 8) / h) * 100)
  const bot = Math.max(58, 100 - ((hh + 8) / h) * 100)
  const wide = w > h * 1.35
  if (n === 2) {
    if (wide && h < 170) return [[68, Math.min(bot, 64)], [32, Math.max(top, 36)]]
    return [[50, bot], [50, top]]
  }
  if (wide) return [[50, bot], [x, bot], [x, top], [50, top], [100 - x, top], [100 - x, bot]]
  const up = Math.max(top + 10, Math.min(34, top + (bot - top) * 0.28))
  const dn = Math.min(bot - 10, Math.max(66, bot - (bot - top) * 0.28))
  return [[50, bot], [x, dn], [x, up], [50, top], [100 - x, up], [100 - x, dn]]
}

function compactBet(n) {
  const felt = $('felt')
  const w = Math.max(felt.clientWidth, 1)
  const h = Math.max(felt.clientHeight, 1)
  return compactPos(n).map(([x, y], i) => {
    const seat = seatsEl.children[i]
    const hole = seat && seat.querySelector('.hole')
    const sh = (seat && seat.offsetHeight) || 80
    const sw = (seat && seat.offsetWidth) || 80
    if (i === 0) return [50, Math.max(52, y - ((sh / 2 + 12) / h) * 100)]
    if (n === 2 || i === 3) {
      const by = Math.min(44, y + ((sh / 2 + 12) / h) * 100)
      return [n === 2 || by >= 32 ? 60 : 50, by]
    }
    const holeY = y + ((((hole && hole.offsetTop) || 0) + ((hole && hole.offsetHeight) || 32) / 2 - sh / 2) / h) * 100
    const inward = ((sw / 2 + 22) / w) * 100
    return [x < 50 ? x + inward : x - inward, holeY]
  })
}

function fitFelt() {
  const felt = $('felt')
  if (!compact()) {
    felt.style.removeProperty('--cw')
    felt.style.removeProperty('--ch')
    felt.style.removeProperty('--seat')
    return
  }
  const w = Math.max(felt.clientWidth, 1)
  const h = Math.max(felt.clientHeight, 1)
  const short = h < 220 || innerHeight <= 500
  const cw = Math.max(18, Math.min(short ? 28 : 34, Math.round(Math.min(w / (w < 360 ? 13.6 : short ? 16 : 11.2), h / (short ? 9.2 : 6.8)))))
  felt.style.setProperty('--cw', cw + 'px')
  felt.style.setProperty('--ch', Math.round(cw * 1.44) + 'px')
  const seat = Math.max(62, Math.min(short ? 96 : 108, Math.round(Math.min(w * (short ? 0.2 : w < 360 ? 0.24 : 0.26), h * (short ? 0.5 : 0.38)))))
  felt.style.setProperty('--seat', seat + 'px')
}

function placeMute() {
  const mute = $('mute')
  const hud = document.querySelector('.hud')
  if (compact() && !arena.classList.contains('hidden')) hud.append(mute)
  else if (mute.parentElement !== root) root.insertBefore(mute, lobby)
}

function syncCompact() {
  root.classList.toggle('compact', compact())
  placeMute()
  fitFelt()
}

function seatRole(n, i) {
  if (i === 0) return 'hero'
  if (n === 2 || i === 3) return 'top'
  return i < 3 ? 'left' : 'right'
}

let mode = null
let engineReady = !window.TILTROOM_BROWSER
let snap = null
let view = null
let busy = false
let muted = false
let audio = null
let master = null
let ambient = null
let nextTimer = 0
let fast = false
let resumeWait = null
let dockLegal = []
const SIZE_NAME = { 2: 'Minimum', 3: '2 BB', 4: '2.5 BB', 5: '3 BB', 6: '4 BB', 7: '⅓ pot', 8: '½ pot', 9: '¾ pot', 10: 'Pot', 11: '1.5× pot' }

function money(n) {
  return Number(n || 0).toLocaleString('en-US')
}

function wait(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms)
    function done() {
      if (resumeWait === done) resumeWait = null
      clearTimeout(t)
      resolve()
    }
    resumeWait = done
  })
}

function skip() {
  if (resumeWait) resumeWait()
}

function pace(ms) {
  return fast ? Math.max(80, Math.round(ms * 0.42)) : ms
}

function ensureAudio() {
  if (!audio) {
    audio = new AudioContext()
    master = audio.createGain()
    master.gain.value = 0.7
    master.connect(audio.destination)
  }
  if (audio.state === 'suspended') audio.resume()
  if (!ambient) startAmbient()
}

function tone(freq, dur, type, peak, slide) {
  if (muted || !audio) return
  const t = audio.currentTime
  const o = audio.createOscillator()
  const g = audio.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(peak, t + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  o.connect(g)
  g.connect(master)
  o.start(t)
  o.stop(t + dur + 0.02)
}

function noise(dur, peak, freq) {
  if (muted || !audio) return
  const t = audio.currentTime
  const n = audio.createBuffer(1, audio.sampleRate * dur, audio.sampleRate)
  const d = n.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const src = audio.createBufferSource()
  const f = audio.createBiquadFilter()
  const g = audio.createGain()
  src.buffer = n
  f.type = 'bandpass'
  f.frequency.value = freq
  g.gain.setValueAtTime(peak, t)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(f)
  f.connect(g)
  g.connect(master)
  src.start(t)
}

function startAmbient() {
  if (!audio || ambient) return
  const o = audio.createOscillator()
  const g = audio.createGain()
  o.type = 'sine'
  o.frequency.value = 92
  g.gain.value = 0.012
  o.connect(g)
  g.connect(master)
  o.start()
  ambient = { o, g }
}

function sfx(name) {
  if (muted) return
  ensureAudio()
  if (name === 'select') tone(640, 0.12, 'triangle', 0.08, 920)
  if (name === 'deal') noise(0.08, 0.12, 1800)
  if (name === 'check') tone(420, 0.07, 'square', 0.04)
  if (name === 'call') { tone(520, 0.08, 'triangle', 0.07); tone(780, 0.1, 'sine', 0.04) }
  if (name === 'raise') { tone(360, 0.1, 'sawtooth', 0.05); tone(540, 0.14, 'triangle', 0.06) }
  if (name === 'fold') tone(280, 0.18, 'sine', 0.06, 140)
  if (name === 'allin') { tone(90, 0.28, 'sine', 0.12, 50); noise(0.2, 0.08, 400) }
  if (name === 'street') noise(0.12, 0.1, 1400)
  if (name === 'win') { tone(523, 0.16, 'sine', 0.07); setTimeout(() => tone(659, 0.16, 'sine', 0.07), 90); setTimeout(() => tone(784, 0.28, 'sine', 0.08), 180) }
  if (name === 'turn') tone(880, 0.14, 'sine', 0.05)
  if (name === 'over') { tone(392, 0.3, 'triangle', 0.07); setTimeout(() => tone(523, 0.4, 'sine', 0.08), 160) }
}

const TIER = {
  'High card': 0,
  'One pair': 1,
  'Two pair': 2,
  'Three of a kind': 2,
  'Straight': 3,
  'Flush': 3,
  'Full house': 4,
  'Four of a kind': 5,
  'Straight flush': 6,
}
const HAND_MS = [1900, 2100, 2500, 3000, 3700, 4600, 5400]
const fxCanvas = $('fx')
const fxCtx = fxCanvas.getContext('2d')
let fxBits = []
let fxRaf = 0
let fxUntil = 0
let fxTimers = []

function later(fn, ms) {
  fxTimers.push(setTimeout(fn, ms))
}

function clearLater() {
  fxTimers.forEach(clearTimeout)
  fxTimers = []
}

function fxSize() {
  if (fxCanvas.width !== innerWidth || fxCanvas.height !== innerHeight) {
    fxCanvas.width = innerWidth
    fxCanvas.height = innerHeight
  }
}

function spawnBurst(n, colors, speed, size) {
  const cx = innerWidth / 2
  const cy = innerHeight * 0.42
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2
    const v = speed * (0.35 + Math.random())
    fxBits.push({
      x: cx, y: cy,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v - speed * 0.35,
      g: 0.07 + Math.random() * 0.14,
      life: 1,
      decay: 0.007 + Math.random() * 0.012,
      r: size * (0.45 + Math.random()),
      color: colors[i % colors.length],
      spin: Math.random() * 6,
      kind: Math.random() < 0.35 ? 'rect' : 'dot',
    })
  }
}

function spawnRain(n, colors) {
  for (let i = 0; i < n; i++) {
    fxBits.push({
      x: Math.random() * innerWidth,
      y: -30 - Math.random() * innerHeight * 0.6,
      vx: (Math.random() - 0.5) * 3,
      vy: 5 + Math.random() * 9,
      g: 0.05,
      life: 1,
      decay: 0.0035,
      r: 3 + Math.random() * 6,
      color: colors[i % colors.length],
      kind: 'rect',
      spin: Math.random() * 8,
    })
  }
}

function spawnRings(n, color) {
  for (let i = 0; i < n; i++) {
    fxBits.push({
      x: innerWidth / 2,
      y: innerHeight * 0.42,
      r: 8,
      grow: 7 + i * 3.4,
      life: 1,
      decay: 0.01,
      color,
      kind: 'ring',
    })
  }
}

function spawnBolt() {
  const pts = []
  let x = innerWidth * (0.2 + Math.random() * 0.6)
  let y = 0
  pts.push([x, y])
  while (y < innerHeight * 0.72) {
    x += (Math.random() - 0.5) * 70
    y += 28 + Math.random() * 36
    pts.push([x, y])
  }
  fxBits.push({ kind: 'bolt', pts, life: 1, decay: 0.07, color: '#fff6c8' })
}

function fxTick() {
  fxSize()
  fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height)
  fxBits = fxBits.filter((p) => p.life > 0)
  fxBits.forEach((p) => {
    p.life -= p.decay
    fxCtx.globalAlpha = Math.max(0, p.life)
    if (p.kind === 'ring') {
      p.r += p.grow
      fxCtx.strokeStyle = p.color
      fxCtx.lineWidth = 5
      fxCtx.beginPath()
      fxCtx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      fxCtx.stroke()
      return
    }
    if (p.kind === 'bolt') {
      fxCtx.strokeStyle = p.color
      fxCtx.lineWidth = 5
      fxCtx.beginPath()
      p.pts.forEach((pt, i) => i ? fxCtx.lineTo(pt[0], pt[1]) : fxCtx.moveTo(pt[0], pt[1]))
      fxCtx.stroke()
      return
    }
    p.vy += p.g
    p.x += p.vx
    p.y += p.vy
    p.spin += 0.22
    fxCtx.save()
    fxCtx.translate(p.x, p.y)
    fxCtx.rotate(p.spin)
    fxCtx.fillStyle = p.color
    if (p.kind === 'rect') fxCtx.fillRect(-p.r, -p.r * 0.35, p.r * 2, p.r * 0.7)
    else {
      fxCtx.beginPath()
      fxCtx.arc(0, 0, p.r, 0, Math.PI * 2)
      fxCtx.fill()
    }
    fxCtx.restore()
  })
  fxCtx.globalAlpha = 1
  if (fxBits.length || performance.now() < fxUntil) fxRaf = requestAnimationFrame(fxTick)
  else fxRaf = 0
}

function kickFx(ms) {
  fxUntil = performance.now() + ms
  if (!fxRaf) fxTick()
}

function stopFx() {
  clearLater()
  fxBits = []
  fxUntil = 0
  fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height)
  $('boom').classList.add('hidden')
  root.classList.remove('shake', 'shake-hard', 'flash', 'flash-gold')
}

function fanfare(tier, doom) {
  if (muted) return
  ensureAudio()
  const notes = doom ? [220, 196, 165, 147, 110] : [196, 247, 294, 392, 494, 587, 784, 988]
  const count = 3 + tier
  for (let i = 0; i < count; i++) {
    later(() => tone(notes[i % notes.length] * (tier > 4 ? 1.25 : 1), 0.2 + tier * 0.05, i % 2 ? 'sawtooth' : 'triangle', 0.05 + tier * 0.014), i * Math.max(48, 96 - tier * 7))
  }
  noise(0.16 + tier * 0.06, 0.07 + tier * 0.025, 280 + tier * 90)
  if (tier >= 2) tone(80, 0.4 + tier * 0.08, 'sine', 0.1 + tier * 0.02, 42)
  if (tier >= 4) {
    later(() => tone(110, 0.7, 'sawtooth', 0.09), 70)
    later(() => noise(0.55, 0.16, 160), 30)
    later(() => tone(523, 0.28, 'square', 0.05), 180)
  }
  if (tier >= 5) {
    ;[392, 494, 587, 784, 988].forEach((f, i) => later(() => tone(f, 0.42, 'sawtooth', 0.07), 120 + i * 90))
    later(() => noise(0.8, 0.2, 120), 20)
  }
  if (tier >= 6) {
    ;[523, 659, 784, 988, 1175, 1319, 1568].forEach((f, i) => later(() => tone(f, 0.55, 'sine', 0.1), 160 + i * 100))
    for (let i = 0; i < 8; i++) later(() => { noise(0.14, 0.14, 1800); tone(90, 0.2, 'square', 0.08, 40) }, 140 * i)
  }
  if (tier >= 7) {
    tone(48, 2.2, 'sine', 0.22, 24)
    for (let i = 0; i < 16; i++) later(() => { tone(660 + i * 55, 0.2, 'square', 0.05); noise(0.16, 0.12, 2200); tone(36, 0.18, 'sine', 0.12) }, 90 * i)
    later(() => { tone(1046, 1.2, 'sine', 0.12); tone(1318, 1.2, 'triangle', 0.1); tone(1568, 1.4, 'sine', 0.09) }, 900)
  }
  if (doom) {
    tone(70, 0.9, 'sawtooth', 0.12, 32)
    later(() => noise(0.7, 0.18, 90), 40)
  }
}

function classify(ev) {
  const hero = ev.winners.includes(0)
  if (ev.winners.length > 1) {
    return { tier: 3, title: 'SPLIT POT', kicker: 'Dead heat', sub: ev.hand || 'Same strength', ms: 2700, doom: false }
  }
  if (ev.fold_win) {
    return { tier: 1, title: hero ? 'THEY FOLD' : 'POT STOLEN', kicker: hero ? 'Uncontested' : 'Folded out', sub: money(ev.pot), ms: 1850, doom: !hero }
  }
  if (ev.royal) {
    return { tier: 7, title: 'ROYAL FLUSH', kicker: 'The rarest crown', sub: hero ? 'You hold the table' : 'The felt bows', ms: 6600, doom: false }
  }
  const tier = TIER[ev.hand] ?? 1
  const title = ev.hand === 'Two pair' ? 'TWO PAIR' : ev.hand === 'Three of a kind' ? 'THREE OF A KIND' : ev.hand === 'Flush' ? 'FLUSH' : ev.hand === 'Straight' ? 'STRAIGHT' : ev.hand === 'Full house' ? 'FULL HOUSE' : ev.hand === 'Four of a kind' ? 'FOUR OF A KIND' : ev.hand === 'Straight flush' ? 'STRAIGHT FLUSH' : ev.hand === 'One pair' ? 'ONE PAIR' : 'HIGH CARD'
  return { tier, title, kicker: hero ? 'You take it' : 'Showdown', sub: ev.hand || 'Showdown', ms: HAND_MS[tier], doom: !hero && tier < 4 }
}

async function playOutcome(spec) {
  const boom = $('boom')
  boom.className = 'boom pop' + (spec.tier >= 4 ? ' rare' : '') + (spec.tier >= 6 ? ' myth' : '') + (spec.doom ? ' doom' : '')
  $('boomKicker').textContent = spec.kicker
  $('boomTitle').textContent = spec.title
  $('boomSub').textContent = spec.sub
  clearLater()
  fxBits = []
  root.classList.toggle('shake', spec.tier >= 3 && spec.tier < 5)
  root.classList.toggle('shake-hard', spec.tier >= 5)
  root.classList.toggle('flash', spec.tier >= 4 && spec.tier < 6)
  root.classList.toggle('flash-gold', spec.tier >= 6)
  fanfare(spec.tier, spec.doom)
  kickFx(spec.ms)
  const colors = spec.doom ? ['#ff7b8a', '#ffd0d6', '#8cecff', '#ffffff'] : spec.tier >= 4 ? ['#ffe08a', '#fff4c2', '#8cecff', '#ffffff', '#ff9f43'] : ['#8cecff', '#e7c98a', '#ffffff']
  spawnBurst(70 + spec.tier * 80, colors, 6 + spec.tier * 1.5, 3 + spec.tier * 0.6)
  spawnRings(1 + spec.tier, colors[0])
  if (spec.tier >= 2) spawnRain(24 + spec.tier * 28, colors)
  if (spec.tier >= 4) {
    for (let i = 0; i < spec.tier + 1; i++) later(() => spawnBurst(90 + spec.tier * 24, colors, 9, 4.5), 260 * i)
  }
  if (spec.tier >= 5) {
    for (let i = 0; i < 5 + spec.tier; i++) later(() => { spawnBurst(110, colors, 11, 5); spawnRings(2, colors[1]) }, 170 * i)
  }
  if (spec.tier >= 6) {
    for (let i = 0; i < 10; i++) later(() => spawnBolt(), 110 * i)
  }
  if (spec.tier >= 7) {
    for (let i = 0; i < 12; i++) later(() => { spawnRain(50, colors); spawnRings(3, '#ffe08a'); spawnBolt(); spawnBurst(80, colors, 12, 6) }, 380 * i)
  }
  await wait(pace(spec.ms))
  clearLater()
  boom.classList.add('hidden')
  root.classList.remove('shake', 'shake-hard', 'flash', 'flash-gold')
}

function setMute(on) {
  muted = on
  $('mute').textContent = muted ? 'Sound off' : 'Sound on'
  if (master) master.gain.value = muted ? 0 : 0.7
}

function slotEl() {
  const el = document.createElement('div')
  el.className = 'slot'
  return el
}

function syncBoard(codes) {
  const want = codes || []
  while (boardEl.children.length < 5) boardEl.append(slotEl())
  while (boardEl.children.length > 5) boardEl.lastChild.remove()
  for (let i = 0; i < 5; i++) {
    const cur = boardEl.children[i]
    const code = want[i]
    if (!code) {
      if (!cur.classList.contains('slot')) boardEl.replaceChild(slotEl(), cur)
      continue
    }
    const key = cardKey(code, false)
    if (cur.dataset.key === key) continue
    const el = cardEl(code, false, false)
    el.dataset.key = key
    el.classList.add('fresh')
    boardEl.replaceChild(el, cur)
  }
}

function formatName(modeName) {
  if (compact()) return modeName === 'six' ? '6-max' : 'Heads-up'
  return modeName === 'six' ? '6-max Sit and Go' : 'Heads-up cash'
}

function cardEl(code, small, down) {
  const el = document.createElement('div')
  el.className = 'card' + (small ? ' sm' : '') + (down ? ' down' : '')
  const face = document.createElement('div')
  face.className = 'face'
  const back = document.createElement('div')
  back.className = 'back'
  if (code && code !== '??') {
    const rank = code[0] === 'T' ? '10' : code[0]
    const suit = code[1]
    if (suit === 'h' || suit === 'd') face.classList.add('red')
    face.innerHTML = `<span class="rank${rank === '10' ? ' wide' : ''}">${rank}</span><span class="pip">${SUIT[suit]}</span><span class="suit">${SUIT[suit]}</span>`
  }
  el.append(face, back)
  return el
}

function blankView(n) {
  return {
    n,
    pot: 0,
    board: [],
    seats: Array.from({ length: n }, (_, seat) => ({
      seat,
      name: seat === 0 ? 'You' : '',
      stack: 0,
      bet: 0,
      cards: [],
      folded: false,
      out: false,
      acting: false,
      dealer: false,
      hero: seat === 0,
      winner: false,
      tag: '',
      bubble: '',
      made: '',
    })),
    status: '',
    log: [],
  }
}

function cardKey(code, down) {
  return (code || '') + (down ? '|d' : '|u')
}

function syncCards(root, codes, small, downAll) {
  const want = codes || []
  while (root.children.length > want.length) root.lastChild.remove()
  want.forEach((code, i) => {
    const down = downAll || code === '??'
    const key = cardKey(code, down)
    const cur = root.children[i]
    if (cur && cur.dataset.key === key) return
    const el = cardEl(code, small, down)
    el.dataset.key = key
    el.classList.add('fresh')
    if (cur) root.replaceChild(el, cur)
    else root.append(el)
  })
}

function ensureSeats(n) {
  if (seatsEl.children.length === n && betsEl.children.length === n) return
  seatsEl.replaceChildren()
  betsEl.replaceChildren()
  const pos = seatPos(n)
  const bets = betPos(n)
  for (let i = 0; i < n; i++) {
    const el = document.createElement('div')
    el.className = 'seat ' + seatRole(n, i)
    el.style.left = pos[i][0] + '%'
    el.style.top = pos[i][1] + '%'
    el.innerHTML = '<div class="bubble"></div><div class="hole"></div><div class="plate"><b></b><span></span><i class="dealer">D</i></div><div class="made"></div>'
    seatsEl.append(el)
    const bet = document.createElement('div')
    bet.className = 'bet'
    bet.style.left = bets[i][0] + '%'
    bet.style.top = bets[i][1] + '%'
    betsEl.append(bet)
  }
}

function placeSeats() {
  if (!view) return
  fitFelt()
  const pos = seatPos(view.n)
  const bets = betPos(view.n)
  ;[...seatsEl.children].forEach((el, i) => {
    el.style.left = pos[i][0] + '%'
    el.style.top = pos[i][1] + '%'
  })
  ;[...betsEl.children].forEach((el, i) => {
    el.style.left = bets[i][0] + '%'
    el.style.top = bets[i][1] + '%'
  })
}

function setStatus(text) {
  if (view) view.status = text
  statusEl.textContent = text
}

function pushLog(text, kind) {
  if (!view) return
  view.log.push({ text, kind: kind || '' })
  if (view.log.length > 12) view.log.shift()
  renderLog()
}

function renderLog() {
  const rows = (view && view.log) || []
  logEl.replaceChildren(...rows.map((row, i) => {
    const li = document.createElement('li')
    li.textContent = row.text
    if (i === rows.length - 1) li.classList.add('now')
    if (row.kind === 'hero') li.classList.add('hero')
    return li
  }))
  logEl.scrollTop = logEl.scrollHeight
}

function turnPrompt(data) {
  const last = [...(data.events || [])].reverse().find((e) => e.type === 'action' && e.seat !== 0)
  const street = data.board.length === 5 ? 'River. ' : data.board.length === 4 ? 'Turn. ' : data.board.length === 3 ? 'Flop. ' : ''
  const call = data.to_call || 0
  const made = data.hero_made ? data.hero_made + '. ' : ''
  const odds = call && data.pot ? ' Pot odds ' + Math.round(100 * call / (data.pot + call)) + '%.' : ''
  const streetBet = Math.max(0, ...data.seats.map((s) => s.bet || 0))
  const ask = call ? 'Your turn: call ' + money(call) + ', raise, or fold.' + odds : streetBet ? 'Your turn: check or raise.' : 'Your turn: check or bet.'
  if (last) {
    const name = data.seats[last.seat].name
    return street + made + name + ' ' + actionText(last).toLowerCase() + '. ' + ask
  }
  return street + made + ask
}

function actionText(ev) {
  if (ev.action === 0) return 'Folds'
  if (ev.label === 'Check') return 'Checks'
  if (ev.action === 1) return 'Calls ' + money(ev.put)
  if (ev.action === 12) return 'All-in ' + money(ev.amount)
  return 'Raises to ' + money(ev.amount)
}

function render() {
  if (!view) return
  $('potLabel').textContent = money(view.pot)
  $('potChip').textContent = view.pot ? money(view.pot) : ''
  statusEl.textContent = view.status || ''
  renderLog()
  syncBoard(view.board)
  ensureSeats(view.n)
  view.seats.forEach((s, i) => {
    const el = seatsEl.children[i]
    el.className = 'seat ' + seatRole(view.n, i) + (s.folded ? ' folded' : '') + (s.out ? ' out' : '') + (s.acting ? ' acting' : '') + (s.winner ? ' winner' : '')
    el.querySelector('.bubble').textContent = s.bubble || ''
    const down = !s.hero && s.cards[0] === '??'
    syncCards(el.querySelector('.hole'), s.cards, !s.hero, down)
    el.querySelector('.plate b').textContent = s.name
    el.querySelector('.plate span').textContent = s.out ? 'Out' : money(s.stack)
    el.querySelector('.dealer').hidden = !s.dealer
    el.querySelector('.made').textContent = s.hero ? (s.made || '') : ''
    betsEl.children[i].textContent = s.bet ? money(s.bet) : ''
  })
  placeSeats()
}

function applySnap(data) {
  const prev = view
  snap = data
  view = {
    n: data.n,
    pot: data.pot,
    board: data.board.slice(),
    status: prev ? prev.status : '',
    log: prev ? prev.log.slice() : [],
    seats: data.seats.map((s, i) => ({
      ...s,
      tag: s.bet ? money(s.bet) : '',
      bubble: prev && prev.seats[i] ? prev.seats[i].bubble : '',
      made: s.hero ? (data.hero_made || '') : '',
    })),
  }
  $('formatLabel').textContent = formatName(data.mode)
  $('handLabel').textContent = 'Hand ' + data.hand
  $('blindLabel').textContent = data.mode === 'six' ? `L${data.level} ${data.sb}/${data.bb}` : `${data.sb}/${data.bb}`
  render()
}

function dockBtn(opt, cls, lines, aria) {
  const b = document.createElement('button')
  b.type = 'button'
  b.className = cls
  b.setAttribute('aria-label', aria)
  lines.forEach(([tag, text, extra]) => {
    const el = document.createElement(tag)
    if (extra) el.className = extra
    el.textContent = text
    b.append(el)
  })
  b.onclick = () => act(opt.action)
  dockLegal.push(opt)
  return b
}

function paintDock(data) {
  dock.replaceChildren()
  dockLegal = []
  if (!data || data.phase !== 'acting' || busy) {
    placeSeats()
    return
  }
  const hero = data.seats[0]
  const fold = data.legal.find((o) => o.action === 0)
  const call = data.legal.find((o) => o.action === 1)
  const raises = data.legal.filter((o) => o.action >= 2 && o.action !== 12).sort((a, b) => a.amount - b.amount)
  let allin = data.legal.find((o) => o.action === 12)
  const streetBet = Math.max(0, ...data.seats.map((s) => s.bet || 0))
  const raising = streetBet > 0
  const verb = raising ? 'Raise' : 'Bet'
  const callPay = call ? Math.min(call.amount || 0, hero.stack) : 0
  const callAllin = !!(call && callPay > 0 && callPay >= hero.stack)
  if (allin && callAllin && !raises.length) allin = null
  const main = document.createElement('div')
  main.className = 'dock-main'
  if (fold) main.append(dockBtn(fold, 'fold', [['span', 'Fold', 'verb']], 'Fold'))
  if (call && !call.amount) {
    main.append(dockBtn(call, 'call', [['span', 'Check', 'verb'], ['span', 'Stay in free', 'sub']], 'Check, stay in free'))
  } else if (call) {
    const odds = data.pot ? Math.round(100 * callPay / (data.pot + callPay)) : 0
    const name = callAllin ? 'Call all-in' : 'Call'
    main.append(dockBtn(call, 'call', [['span', name, 'verb'], ['strong', money(callPay)], ['span', 'Pot odds ' + odds + '%', 'sub']], name + ' ' + callPay))
  }
  dock.append(main)
  if (!raises.length && !allin) {
    fitDock()
    placeSeats()
    return
  }
  const sizes = document.createElement('div')
  sizes.className = 'dock-sizes'
  const addSize = (opt, cls) => {
    const pay = Math.max(0, opt.amount - hero.bet)
    const all = opt.action === 12
    const size = all ? '' : (SIZE_NAME[opt.action] || opt.label)
    const lines = [['span', all ? 'All-in' : verb, 'verb'], ['strong', money(pay)]]
    if (pay !== opt.amount) lines.push(['span', 'to ' + money(opt.amount), 'to'])
    if (size) lines.push(['span', size, 'sub'])
    sizes.append(dockBtn(opt, cls, lines, (all ? 'All-in ' : verb + ' ') + pay + (pay !== opt.amount ? ', to ' + opt.amount : '') + (size ? ', ' + size : '')))
  }
  raises.forEach((opt) => addSize(opt, 'raise'))
  if (allin) addSize(allin, 'allin')
  dock.append(sizes)
  fitDock()
  placeSeats()
}

function fitDock() {
  if (!dock.childElementCount) return
  if (compact()) {
    dock.style.minHeight = ''
    return
  }
  const h = Math.ceil(dock.getBoundingClientRect().height)
  dock.style.minHeight = Math.max(h, parseFloat(dock.style.minHeight) || 0) + 'px'
}

async function playEvents(events) {
  for (const ev of events) {
    if (ev.type === 'blind') {
      const s = view.seats[ev.seat]
      s.bet = ev.amount
      s.stack = Math.max(0, s.stack - ev.amount)
      s.bubble = (ev.kind === 'bb' ? 'Big blind ' : 'Small blind ') + money(ev.amount)
      view.pot += ev.amount
      setStatus(s.name + ' posts ' + s.bubble.toLowerCase())
      pushLog(s.name + ' posts ' + s.bubble.toLowerCase(), s.hero ? 'hero' : '')
      sfx('call')
      render()
      await wait(pace(320))
    } else if (ev.type === 'deal') {
      view.seats[ev.seat].cards = ev.cards.slice()
      setStatus('Dealing cards')
      sfx('deal')
      render()
      await wait(pace(160))
    } else if (ev.type === 'action') {
      const s = view.seats[ev.seat]
      view.seats.forEach((x) => { x.acting = false })
      s.acting = true
      s.bubble = actionText(ev)
      if (ev.action === 0) s.folded = true
      if (ev.put) {
        s.bet += ev.put
        s.stack = Math.max(0, s.stack - ev.put)
        view.pot = ev.pot
      } else {
        view.pot = ev.pot
      }
      const line = s.name + ' ' + s.bubble.toLowerCase()
      setStatus(line)
      pushLog(line, s.hero ? 'hero' : '')
      if (ev.action === 0) sfx('fold')
      else if (ev.action === 12) sfx('allin')
      else if (ev.action === 1 && ev.label === 'Check') sfx('check')
      else if (ev.action === 1) sfx('call')
      else sfx('raise')
      render()
      await wait(pace(ev.seat === 0 ? 500 : 1100))
    } else if (ev.type === 'board') {
      view.seats.forEach((s) => { s.bet = 0; s.acting = false; if (!s.folded) s.bubble = '' })
      view.board = ev.board.slice()
      const street = ev.board.length === 3 ? 'Flop' : ev.board.length === 4 ? 'Turn' : 'River'
      const line = street + ' ' + ev.board.join(' ')
      setStatus(line)
      pushLog(line)
      sfx('street')
      render()
      await wait(pace(800))
    } else if (ev.type === 'showdown') {
      ev.reveals.forEach((r) => {
        view.seats[r.seat].cards = r.cards.slice()
        view.seats[r.seat].bubble = r.hand || 'Showdown'
        pushLog(view.seats[r.seat].name + ' shows ' + r.cards.join(' ') + (r.hand ? ' · ' + r.hand : ''))
      })
      setStatus('Showdown')
      render()
      await wait(pace(1200))
    } else if (ev.type === 'result') {
      view.pot = 0
      ev.winners.forEach((seat) => {
        view.seats[seat].winner = true
        view.seats[seat].stack = ev.stacks[seat]
        view.seats[seat].bubble = 'Wins'
      })
      ev.stacks.forEach((stack, seat) => { view.seats[seat].stack = stack; view.seats[seat].bet = 0; view.seats[seat].acting = false })
      banner.textContent = ev.winners.length > 1 ? ev.winners.map((s) => view.seats[s].name).join(', ') + ' split the pot' : (ev.winners[0] === 0 ? 'You take the pot' : view.seats[ev.winners[0]].name + ' takes the pot')
      setStatus(banner.textContent)
      pushLog(banner.textContent)
      render()
      await playOutcome(classify(ev))
      if (ev.busted && ev.busted.length) {
        const names = ev.busted.map((seat) => view.seats[seat].name).join(', ')
        await playOutcome({
          tier: ev.busted.includes(0) ? 5 : 4,
          title: 'BUSTED',
          kicker: names,
          sub: 'Stack gone',
          ms: ev.busted.includes(0) ? 3000 : 2300,
          doom: true,
        })
      }
    } else if (ev.type === 'game_over') {
      const heroWon = ev.winner === 0
      await playOutcome({
        tier: heroWon ? 6 : 5,
        title: heroWon ? 'CHAMPION' : 'ELIMINATED',
        kicker: heroWon ? 'Last stack standing' : 'The table is closed',
        sub: view.seats[ev.winner].name,
        ms: heroWon ? 5200 : 4200,
        doom: !heroWon,
      })
    }
  }
}

async function api(path, body) {
  if (window.Tiltroom) return window.Tiltroom.api(path, body)
  const res = await fetch(tiltroomUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  })
  return res.json()
}

async function showReleases() {
  const panel = $('releases')
  panel.open = false
  panel.hidden = true
  if (window.TILTROOM_BROWSER) return
  try {
    const res = await fetch(tiltroomUrl('api/checkpoint'))
    if (!res.ok) return
    const { current, history } = await res.json()
    if (!current) return
    $('checkpoint').textContent = `Bots: ${current.replaceAll('-', ' ')}`
    $('releaseHistory').replaceChildren(...history.map(({ name, at }) => {
      const row = document.createElement('li')
      row.textContent = name.replaceAll('-', ' ')
      const date = document.createElement('time')
      date.dateTime = at
      date.textContent = new Date(at).toLocaleDateString('en-GB', { dateStyle: 'medium' })
      row.append(date)
      return row
    }))
    panel.hidden = false
  } catch {
    panel.hidden = true
  }
}

function showLobby() {
  clearTimeout(nextTimer)
  showReleases()
  lobby.classList.remove('hidden')
  arena.classList.add('hidden')
  finale.classList.add('hidden')
  dock.replaceChildren()
  dock.style.minHeight = ''
  banner.textContent = ''
  logEl.replaceChildren()
  seatsEl.replaceChildren()
  betsEl.replaceChildren()
  stopFx()
  syncCompact()
}

function showArena() {
  lobby.classList.add('hidden')
  arena.classList.remove('hidden')
  finale.classList.add('hidden')
  syncCompact()
}

function showFinale(data) {
  const names = data.seats.map((s) => s.name)
  $('finaleKicker').textContent = data.game.hero_won ? 'Victory' : 'Defeat'
  $('finaleTitle').textContent = names[data.game.winner] + (data.game.hero_won ? ' hold the table' : ' wins')
  $('finaleOrder').replaceChildren(...data.game.order.map((seat, i) => {
    const li = document.createElement('li')
    li.textContent = `${i + 1}. ${names[seat]}`
    if (i === 0) li.classList.add('win')
    return li
  }))
  finale.classList.remove('hidden')
}

async function runHand(data, fresh) {
  busy = true
  paintDock(null)
  banner.textContent = ''
  if (fresh) view = blankView(data.n)
  const start = data.mode === 'six' ? 5000 : 10000
  data.seats.forEach((s, i) => {
    const seat = view.seats[i]
    seat.name = s.name
    seat.stack = fresh ? (s.out ? 0 : start) : (snap ? snap.seats[i].stack : s.stack)
    seat.dealer = s.dealer
    seat.out = s.out
    seat.cards = []
    seat.bet = 0
    seat.folded = false
    seat.winner = false
    seat.tag = ''
    seat.bubble = ''
    seat.made = ''
    seat.acting = false
    seat.hero = s.hero
  })
  view.board = []
  view.pot = 0
  view.log = []
  setStatus('New hand')
  render()
  await playEvents(data.events)
  applySnap(data)
  busy = false
  if (data.phase === 'acting') {
    view.seats.forEach((s) => { s.acting = s.hero })
    const prompt = turnPrompt(data)
    setStatus(prompt)
    render()
    sfx('turn')
    paintDock(data)
  } else if (data.phase === 'hand_over') {
    nextTimer = setTimeout(nextHand, 400)
  } else if (data.phase === 'game_over') {
    showFinale(data)
  }
}

async function startGame() {
  if (!mode || !engineReady) return
  ensureAudio()
  sfx('select')
  showArena()
  const data = await api('/api/start', { mode })
  await runHand(data, true)
}

async function act(action) {
  if (busy) return
  busy = true
  paintDock(null)
  const data = await api('/api/act', { action })
  if (!data.ok) {
    busy = false
    paintDock(snap)
    return
  }
  await playEvents(data.events)
  applySnap(data)
  busy = false
  if (data.phase === 'acting') {
    view.seats.forEach((s) => { s.acting = s.hero })
    const prompt = turnPrompt(data)
    setStatus(prompt)
    render()
    sfx('turn')
    paintDock(data)
  } else if (data.phase === 'hand_over') {
    nextTimer = setTimeout(nextHand, 400)
  } else if (data.phase === 'game_over') {
    showFinale(data)
  }
}

async function nextHand() {
  if (!snap || snap.phase !== 'hand_over') return
  const data = await api('/api/next')
  await runHand(data, false)
}

function dust() {
  const c = $('dust')
  const ctx = c.getContext('2d')
  const dots = Array.from({ length: 70 }, () => ({
    x: Math.random(),
    y: Math.random(),
    r: Math.random() * 1.4 + 0.2,
    v: Math.random() * 0.00025 + 0.00005,
  }))
  function frame() {
    if (c.width !== innerWidth || c.height !== innerHeight) {
      c.width = innerWidth
      c.height = innerHeight
    }
    ctx.clearRect(0, 0, c.width, c.height)
    ctx.fillStyle = 'rgba(180, 230, 255, 0.28)'
    dots.forEach((d) => {
      d.y -= d.v
      if (d.y < 0) d.y = 1
      ctx.beginPath()
      ctx.arc(d.x * c.width, d.y * c.height, d.r, 0, Math.PI * 2)
      ctx.fill()
    })
    requestAnimationFrame(frame)
  }
  frame()
}

document.querySelectorAll('.mode').forEach((btn) => {
  btn.onclick = () => {
    mode = btn.dataset.mode
    document.querySelectorAll('.mode').forEach((b) => {
      const on = b === btn
      b.classList.toggle('on', on)
      b.setAttribute('aria-pressed', on ? 'true' : 'false')
    })
    sit.disabled = !engineReady
    ensureAudio()
    sfx('select')
  }
})

sit.onclick = startGame
$('again').onclick = startGame
$('home').onclick = showLobby
$('leave').onclick = showLobby
$('mute').onclick = () => {
  ensureAudio()
  setMute(!muted)
}
$('pace').onclick = () => {
  fast = !fast
  $('pace').classList.toggle('on', fast)
  $('pace').textContent = fast ? 'Fast on' : 'Fast'
}
$('boom').onclick = skip
document.addEventListener('keydown', (e) => {
  if (e.repeat) return
  const key = e.key.toLowerCase()
  if (key === 'm') {
    ensureAudio()
    setMute(!muted)
    return
  }
  if (!$('boom').classList.contains('hidden') || busy) {
    if (key === ' ' || key === 'enter' || key === 'escape') {
      e.preventDefault()
      skip()
    }
    return
  }
  if (!snap || snap.phase !== 'acting' || arena.classList.contains('hidden')) return
  if (key === 'f') {
    const fold = dockLegal.find((o) => o.action === 0)
    if (fold) act(0)
  } else if (key === 'c' || key === ' ') {
    e.preventDefault()
    const call = dockLegal.find((o) => o.action === 1)
    if (call) act(1)
  } else if (key === 'a') {
    const allin = dockLegal.find((o) => o.action === 12)
    if (allin) act(12)
  } else if (key >= '1' && key <= '9') {
    const raises = dockLegal.filter((o) => o.action >= 2 && o.action !== 12)
    const opt = raises[Number(key) - 1]
    if (opt) act(opt.action)
  }
})

addEventListener('resize', () => {
  syncCompact()
  placeSeats()
  dock.style.minHeight = ''
  fitDock()
  if (snap) $('formatLabel').textContent = formatName(snap.mode)
})

new ResizeObserver(() => {
  if (!arena.classList.contains('hidden')) placeSeats()
}).observe($('felt'))


window.tiltroomReady = () => {
  engineReady = true
  sit.disabled = !mode
}

showReleases()
syncCompact()
dust()
