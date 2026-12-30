/**
 * Leitura do controle com o menor custo possível.
 *
 * Por que um iframe: enquanto alguma página visível usa a Gamepad API, o Chromium consulta os controles
 * ~60 vezes por segundo no processo principal (cerca de 10% de um núcleo), e só para quando essa página
 * some. Lendo o controle de dentro de um iframe vazio, dá para desligar essa consulta removendo o iframe
 * quando a janela perde o foco. O app só reage ao controle com a janela em foco, então nada se perde.
 *
 * Sem controle ativo, a checagem é lenta (2x por segundo); com controle, acompanha cada quadro.
 */
type Listener = (pad: Gamepad, now: number) => void

const listeners = new Set<Listener>()
const IDLE_CHECK_MS = 500

let frame: HTMLIFrameElement | null = null
let raf = 0
let idleTimer = 0
let running = false

function padSource(): Navigator | null {
  if (!frame || !frame.isConnected) {
    frame = document.createElement('iframe')
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none'
    document.body.appendChild(frame)
  }
  return frame.contentWindow?.navigator ?? null
}

function firstPad(): Gamepad | null {
  try {
    const pads = padSource()?.getGamepads() ?? []
    for (const p of pads) if (p && p.connected) return p
  } catch {
    /* iframe ainda carregando */
  }
  return null
}

function schedule(fast: boolean): void {
  if (!running) return
  if (fast) raf = requestAnimationFrame(tick)
  else idleTimer = window.setTimeout(() => tick(performance.now()), IDLE_CHECK_MS)
}

function tick(now: number): void {
  raf = 0
  idleTimer = 0
  if (!running) return
  const pad = firstPad()
  if (pad) for (const l of listeners) l(pad, now)
  schedule(pad !== null)
}

function start(): void {
  if (running || !listeners.size || !document.hasFocus()) return
  running = true
  tick(performance.now())
}

function stop(): void {
  running = false
  cancelAnimationFrame(raf)
  window.clearTimeout(idleTimer)
  raf = idleTimer = 0
  frame?.remove() // some a página que usava a Gamepad API: o Chromium para de consultar os controles
  frame = null
}

window.addEventListener('focus', start)
window.addEventListener('blur', stop)
document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()))

/** Recebe o estado do controle a cada leitura, só enquanto a janela está em foco. */
export function subscribeGamepad(l: Listener): () => void {
  listeners.add(l)
  start()
  return () => {
    listeners.delete(l)
    if (!listeners.size) stop()
  }
}
