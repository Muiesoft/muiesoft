window.TILTROOM_BASE = window.TILTROOM_BASE || new URL('.', location.href).href
window.tiltroomUrl = (path) => new URL(String(path).replace(/^\//, ''), window.TILTROOM_BASE).href
