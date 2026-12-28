const PY_FILES = ['abstract.py', 'browser.py', 'encode.py', 'engine.py', 'history.py', 'table.py']

function pickAction(logits, mask, greedy, draw) {
  const z = Array.from(logits, (v, i) => (mask[i] > 0 ? v : -1e9))
  let m = -Infinity
  for (const v of z) if (v > m) m = v
  const ex = z.map((v) => Math.exp(v - m))
  const sum = ex.reduce((a, b) => a + b, 0)
  const p = ex.map((v) => v / sum)
  if (greedy) {
    let best = 0
    for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i
    return best
  }
  let cdf = 0
  const cdfs = p.map((v) => (cdf += v))
  const last = cdfs[cdfs.length - 1]
  let action = 0
  for (let i = 0; i < cdfs.length; i++) if (cdfs[i] <= draw * last) action += 1
  return action
}

function setLoad(text) {
  const el = document.getElementById('loadState')
  if (!el) return
  el.hidden = !text
  el.textContent = text || ''
}

async function boot() {
  setLoad('Loading table')
  ort.env.wasm.wasmPaths = tiltroomUrl('vendor/ort/')
  ort.env.wasm.numThreads = 1
  const session = await ort.InferenceSession.create(tiltroomUrl('model/shared.onnx'), { executionProviders: ['wasm'] })
  const pyodide = await loadPyodide({ indexURL: tiltroomUrl('vendor/pyodide/') })
  await pyodide.loadPackage(['numpy', 'micropip'])
  const micropip = pyodide.pyimport('micropip')
  await micropip.install(tiltroomUrl('vendor/wheels/pokerkit-0.7.9-py3-none-any.whl'), { deps: false })
  for (const name of PY_FILES) {
    const text = await (await fetch(tiltroomUrl('py/' + name))).text()
    pyodide.FS.writeFile('/home/pyodide/' + name, text)
  }
  pyodide.runPython('import browser')
  const py = pyodide.pyimport('browser')

  async function infer() {
    const q = JSON.parse(py.query())
    const feeds = { obs: new ort.Tensor('float32', Float32Array.from(q.obs), [1, q.obs.length]) }
    const out = await session.run(feeds)
    return pickAction(out.logits.data, q.mask, q.greedy, q.draw)
  }

  async function pump(raw) {
    let snap = JSON.parse(raw)
    while (snap.ok && snap.phase === 'bot') {
      snap = JSON.parse(py.apply_bot(await infer()))
    }
    return snap
  }

  window.Tiltroom = {
    async api(path, body) {
      if (path === '/api/start') return pump(py.start(body.mode))
      if (path === '/api/act') return pump(py.act(body.action))
      if (path === '/api/next') return pump(py.next_hand())
      return { ok: false, error: 'missing' }
    },
  }
  setLoad('')
  if (window.tiltroomReady) window.tiltroomReady()
}

boot().catch((err) => {
  console.error(err)
  setLoad('Could not load the table')
})
