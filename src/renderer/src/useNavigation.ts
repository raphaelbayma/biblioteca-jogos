import { useEffect, useRef } from 'react'
import { subscribeGamepad } from './gamepad'

/**
 * Navegação por teclado e controle (API Gamepad).
 *
 *   Setas / D-pad / analógico esquerdo   mover entre os jogos
 *   Enter / A                            jogar
 *   I / Y                                abrir ou fechar detalhes
 *   Esc / B                              fechar detalhes
 *   Q, E / LB, RB                        plataforma anterior / próxima
 *   X, C / X                             conquistas (modo tela cheia)
 *
 * O controle só é lido com a janela em foco: jogando com ele, a biblioteca (minimizada) não reage.
 */
export interface NavHandlers {
  move: (dx: number, dy: number) => void
  confirm: () => void
  details: () => void
  back: () => void
  prevTab: () => void
  nextTab: () => void
  /** Start (botão 9) ou F11: entra/sai da tela cheia. */
  start?: () => void
  /** Select/Back (botão 8). */
  select?: () => void
  /** Botão X (botão 2), ou X / C no teclado. */
  extra?: () => void
}

const REPEAT_DELAY = 380
const REPEAT_RATE = 110
const DEADZONE = 0.55

function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

export function useNavigation(handlers: NavHandlers, enabled: boolean): void {
  const ref = useRef(handlers)
  ref.current = handlers
  const enabledRef = useRef(enabled)
  enabledRef.current = enabled

  // Teclado
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!enabledRef.current) return
      if (e.key === 'F11' && ref.current.start) {
        e.preventDefault()
        ref.current.start()
        return
      }
      if (e.key === 'Escape') {
        // Digitando: o Esc só sai do campo (o texto fica). O próximo Esc já é "voltar".
        if (isTyping(e.target)) {
          ;(e.target as HTMLElement).blur()
          return
        }
        ref.current.back()
        return
      }
      if (isTyping(e.target) || e.ctrlKey || e.altKey || e.metaKey) return
      // Enter num botão em foco aciona o botão, não "jogar" o jogo selecionado na grade.
      if (e.key === 'Enter' && e.target instanceof HTMLElement && e.target.closest('button, a, summary')) return
      // Navegar pela grade com as setas tira o foco do botão clicado antes (sidebar, barra de cima),
      // para o Enter seguinte voltar a jogar o jogo selecionado.
      if (e.key.startsWith('Arrow') && e.target instanceof HTMLElement && e.target.closest('button')) e.target.blur()
      const h = ref.current
      const map: Record<string, () => void> = {
        ArrowLeft: () => h.move(-1, 0),
        ArrowRight: () => h.move(1, 0),
        ArrowUp: () => h.move(0, -1),
        ArrowDown: () => h.move(0, 1),
        Enter: h.confirm,
        i: h.details,
        I: h.details,
        q: h.prevTab,
        Q: h.prevTab,
        e: h.nextTab,
        E: h.nextTab,
        ...(h.extra ? { x: h.extra, X: h.extra, c: h.extra, C: h.extra } : {})
      }
      const fn = map[e.key]
      if (fn) {
        // Enter num botão focado deve acionar o botão, não "jogar".
        if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return
        e.preventDefault()
        fn()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Controle
  useEffect(() => {
    const prev: boolean[] = []
    let heldDir: string | null = null
    let heldSince = 0
    let lastRepeat = 0
    let lastTick = 0

    // Grava o estado atual dos botões sem disparar nada.
    const remember = (pad: Gamepad): void => {
      pad.buttons.forEach((b, i) => (prev[i] = b.pressed))
    }

    return subscribeGamepad((pad, now) => {
      // Primeira leitura, ou leituras interrompidas (janela perdeu o foco): só registra o que já está
      // pressionado. Um botão que já vinha apertado não conta como aperto novo. Sem isso, o Start que
      // abre a tela cheia era lido de novo pela tela cheia recém-aberta, que fechava na hora.
      if (lastTick === 0 || now - lastTick > 250) {
        heldDir = null
        lastTick = now
        remember(pad)
        return
      }
      lastTick = now
      if (!enabledRef.current) {
        // Desligada (outra tela está com o controle): segue acompanhando os botões, para não
        // disparar com um botão ainda segurado quando voltar a ser ligada.
        heldDir = null
        remember(pad)
        return
      }
      const h = ref.current
      const pressed = (i: number): boolean => !!pad.buttons[i]?.pressed

      // Botões: dispara na borda de descida
      const edge = (i: number, fn: () => void): void => {
        const p = pressed(i)
        if (p && !prev[i]) fn()
        prev[i] = p
      }
      edge(0, h.confirm)
      edge(1, h.back)
      edge(3, h.details)
      edge(4, h.prevTab)
      edge(5, h.nextTab)
      if (h.start) edge(9, h.start)
      if (h.select) edge(8, h.select)
      if (h.extra) edge(2, h.extra)

      // Direção: D-pad ou analógico, com repetição ao segurar
      const ax = pad.axes[0] ?? 0
      const ay = pad.axes[1] ?? 0
      let dir: string | null = null
      if (pressed(12) || ay < -DEADZONE) dir = 'up'
      else if (pressed(13) || ay > DEADZONE) dir = 'down'
      else if (pressed(14) || ax < -DEADZONE) dir = 'left'
      else if (pressed(15) || ax > DEADZONE) dir = 'right'

      const fire = (d: string): void => {
        if (d === 'up') h.move(0, -1)
        if (d === 'down') h.move(0, 1)
        if (d === 'left') h.move(-1, 0)
        if (d === 'right') h.move(1, 0)
      }
      if (dir !== heldDir) {
        heldDir = dir
        heldSince = now
        lastRepeat = now
        if (dir) fire(dir)
      } else if (dir && now - heldSince > REPEAT_DELAY && now - lastRepeat > REPEAT_RATE) {
        lastRepeat = now
        fire(dir)
      }
    })
  }, [])
}
